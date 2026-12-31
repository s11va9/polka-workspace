import { createHash, randomUUID } from "node:crypto";
import { pool, transaction, type PoolClient } from "@polka/db";
import { SYSTEM_ACTOR } from "@polka/kernel";
import { EventSchema, FileRecordSchema, type FileRecord } from "@polka/contracts";
import { journal } from "@polka/identity-port";
import { inspectBytes, type FileContentType } from "../domain/policy.js";
import type { StoragePort } from "../infrastructure/s3.js";
import type { ScannerPort } from "../infrastructure/clamav.js";
type Row = {
  id: string;
  project_id: string | null;
  page_id: string | null;
  organization_id: string;
  task_id: string | null;
  actor_id: string;
  object_key: string;
  upload_id: string | null;
  filename: string;
  content_type: FileContentType;
  size: string;
  expected_sha256: string | null;
  state: FileRecord["state"];
  version: number;
  attempts: number;
  created_at: Date;
  rejection: FileRecord["rejection"];
  lease_token: string | null;
};
const dto = (r: Row) =>
  FileRecordSchema.parse({
    id: r.id,
    projectId: r.project_id,
    pageId: r.page_id,
    taskId: r.task_id,
    uploadedBy: r.actor_id,
    filename: r.filename,
    contentType: r.content_type,
    size: Number(r.size),
    state: r.state,
    version: r.version,
    createdAt: r.created_at.toISOString(),
    rejection: r.rejection,
  });
async function changed(c: PoolClient, row: Row, action: string) {
  const commandId = randomUUID();
  await journal(c, {
    organizationId: row.organization_id,
    actor: SYSTEM_ACTOR,
    action,
    objectType: "upload",
    objectId: row.id,
    correlationId: commandId,
  });
  // The initiating user is the event's actor; the audit entry explicitly attributes this transition to system.
  const page = row.page_id
    ? (
        await c.query<{ project_id: string | null; owner_id: string | null }>(
          "SELECT project_id,owner_id FROM pages WHERE id=$1 AND organization_id=$2 FOR SHARE",
          [row.page_id, row.organization_id],
        )
      ).rows[0]
    : null;
  const event = EventSchema.parse({
    eventId: randomUUID(),
    schemaVersion: 1,
    eventType: page ? (page.project_id ? "page.changed" : "page.personal_changed") : "file.updated",
    organizationId: row.organization_id,
    scopeId: page ? (page.project_id ?? page.owner_id!) : row.project_id!,
    actorId: row.actor_id,
    aggregateId: row.id,
    aggregateVersion: row.version,
    occurredAt: new Date().toISOString(),
    correlationId: commandId,
    causationId: commandId,
    payload: page
      ? page.project_id
        ? { projectId: page.project_id }
        : { userId: page.owner_id! }
      : { uploadId: row.id, taskId: row.task_id },
  });
  await c.query("INSERT INTO outbox_events(id,scope_id,event) VALUES($1,$2,$3)", [
    event.eventId,
    event.scopeId,
    JSON.stringify(event),
  ]);
}
// One bounded row per call; SKIP LOCKED + a durable lease supports multiple workers and crash recovery.
// No scanner or object-storage network call holds a SQL transaction or row lock.
export async function processFile(store: StoragePort, scanner: ScannerPort) {
  const claimed = await transaction(async (c) => {
    const row = (
      await c.query<Row>(`SELECT u.* FROM uploads u
      WHERE (u.lease_until IS NULL OR u.lease_until < now()) AND (u.retry_at IS NULL OR u.retry_at <= now())
      AND (u.state IN ('pending_scan','scanning','aborting','deleting')
       OR (u.state='completing' AND u.updated_at < now()-interval '3 minutes')
       OR (u.state IN ('preparing','pending') AND u.updated_at < now()-interval '24 hours')
       OR (u.state='quarantined' AND u.purged_at IS NULL))
      ORDER BY u.updated_at,u.id FOR UPDATE OF u SKIP LOCKED LIMIT 1`)
    ).rows[0];
    if (!row) return null;
    const lease = randomUUID(),
      state = ["pending_scan", "scanning"].includes(row.state)
        ? "scanning"
        : ["preparing", "pending"].includes(row.state)
          ? "aborting"
          : row.state;
    await c.query(
      "UPDATE uploads SET state=$2,lease_token=$3,lease_until=now()+interval '240 seconds',attempts=attempts+1 WHERE id=$1",
      [row.id, state, lease],
    );
    return { ...row, state: state as Row["state"], lease_token: lease, attempts: row.attempts + 1 };
  });
  if (!claimed) return false;
  const row = claimed;
  try {
    if (row.state === "scanning") {
      if (!row.expected_sha256) {
        await finish("quarantined", "legacy_unverifiable", null, null);
        return true;
      }
      const bytes = await store.bytes(row.object_key),
        actual = createHash("sha256").update(bytes).digest("hex"),
        rejected = inspectBytes(bytes, row.content_type, Number(row.size), row.expected_sha256);
      if (rejected) {
        await finish("quarantined", rejected, actual, null);
        return true;
      }
      const verdict = await scanner.scan(bytes);
      await finish(
        verdict.clean ? "available" : "quarantined",
        verdict.clean ? null : "malware",
        actual,
        verdict.engine,
      );
    } else if (row.state === "completing") {
      const object = await store.head(row.object_key);
      if (object?.size === Number(row.size)) {
        await finish("pending_scan", null, null, null); // Reconcile object committed before a crashed API's SQL commit.
      } else {
        if (!object && Date.now() - row.created_at.getTime() < 3600000)
          throw new Error("file_completion_waiting");
        if (row.upload_id) await store.abort(row.object_key, row.upload_id);
        await store.remove(row.object_key);
        await finish("aborted", object ? "size" : null, null, null);
      }
    } else {
      if (row.upload_id) await store.abort(row.object_key, row.upload_id);
      await store.remove(row.object_key);
      if (row.state === "quarantined") {
        await pool.query(
          "UPDATE uploads SET purged_at=now(),lease_token=NULL,lease_until=NULL,retry_at=NULL WHERE id=$1 AND lease_token=$2",
          [row.id, row.lease_token],
        );
      } else await finish(row.state === "deleting" ? "deleted" : "aborted", row.rejection, null, null);
    }
    return true;
  } catch {
    // Fail closed: stale signatures, unavailable daemon, S3 timeout or SQL error cannot make a file available.
    await pool.query(
      `UPDATE uploads SET state=CASE WHEN state='scanning' THEN 'pending_scan' ELSE state END,
      lease_token=NULL,lease_until=NULL,retry_at=now()+($3::int*interval '1 second') WHERE id=$1 AND lease_token=$2`,
      [row.id, row.lease_token, Math.min(1800, 5 * 2 ** Math.min(row.attempts, 9))],
    );
    console.error("file_lifecycle_retry"); // Never include filename, bytes, storage keys or tokens.
    return true;
  }
  async function finish(
    state: Row["state"],
    rejection: Row["rejection"],
    checksum: string | null,
    engine: string | null,
  ) {
    await transaction(async (c) => {
      const updated = (
        await c.query<Row>(
          `UPDATE uploads SET state=$3,rejection=$4,actual_sha256=$5,
        scanner_engine=$6,version=version+1,lease_token=NULL,lease_until=NULL,retry_at=NULL,updated_at=now(),
        purged_at=CASE WHEN $3 IN ('aborted','deleted') THEN now() ELSE purged_at END
        WHERE id=$1 AND lease_token=$2 RETURNING *`,
          [row.id, row.lease_token, state, rejection, checksum, engine],
        )
      ).rows[0];
      if (!updated) return; // A newer lease/command owns this row.
      const result = { ...updated, organization_id: row.organization_id };
      if (row.state === "completing") {
        await c.query(
          `UPDATE upload_operations SET result=$2,error_code=$3,error_status=$4
          WHERE upload_id=$1 AND command_type='complete' AND result IS NULL AND error_code IS NULL`,
          [
            row.id,
            state === "pending_scan" ? JSON.stringify(dto(result)) : null,
            state === "pending_scan" ? null : "conflict",
            state === "pending_scan" ? null : 409,
          ],
        );
      }
      // An API mutation acknowledges aborting/deleting; its cached response stays frozen during cleanup.
      await changed(c, result, `file.${state}`);
    });
  }
}
// MinIO's ListMultipartUploads accepts only an exact key, never a directory prefix.
// Every app key is recorded before CreateMultipartUpload. Sweep terminal manifests once all
// capabilities have expired; unknown IDs after a crash are therefore enumerable by that key.
export async function cleanupOrphanUploads(store: StoragePort) {
  const rows = (
    await pool.query<{ id: string; object_key: string }>(`SELECT id,object_key FROM uploads
    WHERE state IN ('available','quarantined','aborted','deleted') AND multipart_checked_at IS NULL
    AND updated_at < now()-interval '24 hours' ORDER BY updated_at,id LIMIT 50`)
  ).rows;
  let removed = 0;
  for (const row of rows) {
    const items = await store.orphanUploads(new Date(Date.now() - 86400000), row.object_key);
    for (const item of items) {
      await store.abort(item.key, item.uploadId);
      removed++;
    }
    await pool.query(
      "UPDATE uploads SET multipart_checked_at=now() WHERE id=$1 AND state IN ('available','quarantined','aborted','deleted') AND updated_at<now()-interval '24 hours'",
      [row.id],
    );
  }
  return removed;
}
