import { randomUUID } from "node:crypto";
import { pool, transaction, type PoolClient } from "@polka/db";
import { DomainError, SYSTEM_ACTOR, type Actor } from "@polka/kernel";
import { z, TemplateCloneSchema, EventSchema } from "@polka/contracts";
import { lockActor, lockSession, requireActiveProject, requirePage, journal } from "@polka/identity-port";
import { inspectBytes } from "../domain/policy.js";
import type { StoragePort } from "../infrastructure/s3.js";
import type { ScannerPort } from "../infrastructure/clamav.js";
const Manifest = z.strictObject({
  id: z.uuid(),
  key: z.string().min(1).max(1024),
  filename: z.string().min(1).max(255),
  contentType: z.enum([
    "text/plain",
    "image/png",
    "image/jpeg",
    "application/pdf",
    "application/octet-stream",
  ]),
  kind: z.enum(["file", "image"]),
  size: z.number().int().positive().max(20971520),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export const TemplateAssetManifests = z.array(Manifest).max(100);
type Manifest = z.infer<typeof Manifest>;
export type CloneBatch = {
  id: string;
  organization_id: string;
  actor_id: string;
  session_id: string | null;
  auth_expires_at: Date;
  auth_stamp?: string;
  source_page_id: string;
  destination_project_id: string | null;
  destination_parent_id: string | null;
  page_id: string;
  state: "copying" | "paused" | "ready" | "published" | "failed" | "cancelled";
  error_code:
    "access" | "source_changed" | "malware" | "checksum" | "content_type" | "size" | "expired" | null;
  expires_at: Date;
};
type Item = {
  id: string;
  batch_id: string;
  source_id: string;
  source_key: string;
  filename: string;
  content_type: Manifest["contentType"];
  kind: Manifest["kind"];
  size: string;
  sha256: string;
  state: "pending" | "copying" | "ready";
  object_key: string | null;
  scanner_engine: string | null;
  lease_token: string | null;
  lease_until: Date | null;
  attempts: number;
};
const absent = () => new DomainError("not_found", 404, "Операция копирования недоступна");
async function changed(
  c: PoolClient,
  row: Pick<CloneBatch, "id" | "organization_id" | "actor_id" | "source_page_id">,
  action: string,
  commandId: string = randomUUID(),
  actor: Pick<Actor, "id"> | typeof SYSTEM_ACTOR = SYSTEM_ACTOR,
) {
  await journal(c, {
    organizationId: row.organization_id,
    actor,
    action,
    objectType: "page",
    objectId: row.source_page_id,
    correlationId: commandId,
  });
  const event = EventSchema.parse({
    eventId: randomUUID(),
    schemaVersion: 1,
    eventType: "personal.changed",
    organizationId: row.organization_id,
    scopeId: row.actor_id,
    actorId: row.actor_id,
    aggregateId: row.id,
    aggregateVersion: 1,
    occurredAt: new Date().toISOString(),
    correlationId: commandId,
    causationId: commandId,
    payload: { userId: row.actor_id },
  });
  await c.query("INSERT INTO outbox_events(id,scope_id,event) VALUES($1,$2,$3)", [
    event.eventId,
    row.actor_id,
    JSON.stringify(event),
  ]);
}
export async function captureTemplateAssets(
  c: PoolClient,
  actor: Actor,
  pageId: string,
  refs: ReadonlyMap<string, "file" | "image">,
) {
  await requirePage(actor, pageId, ["read", "export"], c);
  const rows = (
    await c.query<{
      id: string;
      object_key: string;
      filename: string;
      content_type: Manifest["contentType"];
      size: string;
      actual_sha256: string;
    }>(
      "SELECT id,object_key,filename,content_type,size,actual_sha256 FROM uploads WHERE organization_id=$1 AND page_id=$2 AND id=ANY($3::uuid[]) AND state='available' ORDER BY id FOR SHARE",
      [actor.organizationId, pageId, [...refs.keys()]],
    )
  ).rows;
  if (rows.length !== refs.size)
    throw new DomainError(
      "template_asset_unavailable",
      409,
      "Вложение шаблона недоступно. Дождитесь проверки файла или удалите недоступный блок.",
    );
  return TemplateAssetManifests.parse(
    rows.map((r) => ({
      id: r.id,
      key: r.object_key,
      filename: r.filename,
      contentType: r.content_type,
      size: Number(r.size),
      sha256: r.actual_sha256,
      kind: refs.get(r.id)!,
    })),
  ).map((a) => {
    if (a.kind === "image" && !["image/png", "image/jpeg"].includes(a.contentType))
      throw new DomainError("template_asset_unavailable", 409, "Неверный тип изображения в шаблоне");
    return a;
  });
}
export async function getCloneBatch(c: PoolClient, actor: Actor, id: string, lock = false) {
  const row = (
    await c.query<CloneBatch>(
      `SELECT *,auth_expires_at::text AS auth_stamp FROM file_clone_batches WHERE id=$1 AND actor_id=$2 AND organization_id=$3 ${lock ? "FOR UPDATE" : ""}`,
      [id, actor.id, actor.organizationId],
    )
  ).rows[0];
  if (!row) throw absent();
  return row;
}
// Same organization tree lock order as page creation/move. Never held during storage/scanner I/O.
export async function guardCloneDestination(
  c: PoolClient,
  actor: Actor,
  projectId: string | null,
  parentId: string | null,
  attach = true,
) {
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    "polka:page-tree:" + actor.organizationId,
  ]);
  const current = await lockActor(c, actor);
  if (projectId) await requireActiveProject(current, projectId, attach ? ["create", "attach"] : "create", c);
  else if (current.accountType !== "internal")
    throw new DomainError("forbidden", 403, "Личные документы доступны сотрудникам");
  if (parentId) {
    await requirePage(actor, parentId, attach ? ["create", "attach"] : "create", c);
    const r = (
      await c.query<{ project_id: string | null; owner_id: string | null }>(
        "SELECT project_id,owner_id FROM pages WHERE id=$1 AND organization_id=$2",
        [parentId, actor.organizationId],
      )
    ).rows[0];
    if (!r || r.project_id !== projectId || r.owner_id !== (projectId ? null : actor.id)) throw absent();
  }
  await lockSession(c, actor);
}
export async function guardCloneBatch(c: PoolClient, actor: Actor, row: CloneBatch) {
  await guardCloneDestination(c, actor, row.destination_project_id, row.destination_parent_id);
  if (row.state !== "published") await requirePage(actor, row.source_page_id, ["read", "export"], c);
  // Once published this is an independent page; source revoke must not revoke the new copy.
  else await requirePage(actor, row.page_id, "read", c);
  await lockSession(c, actor);
}
export async function createCloneBatch(
  c: PoolClient,
  actor: Actor,
  input: {
    id: string;
    pageId: string;
    sourcePageId: string;
    projectId: string | null;
    parentId: string | null;
    assets: unknown;
    commandId: string;
  },
) {
  const assets = TemplateAssetManifests.parse(input.assets);
  if (!assets.length || assets.reduce((n, a) => n + a.size, 0) > 200 * 1024 * 1024)
    throw new DomainError("quota_exceeded", 409, "Шаблон допускает до 100 вложений суммарно до 200 МиБ");
  await guardCloneDestination(c, actor, input.projectId, input.parentId);
  await requirePage(actor, input.sourcePageId, ["read", "export"], c);
  const active = (
    await c.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM file_clone_batches WHERE actor_id=$1 AND state IN ('copying','ready','paused')",
      [actor.id],
    )
  ).rows[0]!.n;
  if (active >= 5)
    throw new DomainError(
      "quota_exceeded",
      409,
      "Не больше пяти незавершённых копирований. Завершите или отмените предыдущую операцию.",
    );
  await c.query(
    "INSERT INTO file_clone_batches(id,organization_id,actor_id,session_id,auth_expires_at,source_page_id,destination_project_id,destination_parent_id,page_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [
      input.id,
      actor.organizationId,
      actor.id,
      actor.sessionId ?? null,
      new Date(actor.expiresAt),
      input.sourcePageId,
      input.projectId,
      input.parentId,
      input.pageId,
    ],
  );
  for (const a of assets)
    await c.query(
      "INSERT INTO file_clone_items(id,batch_id,source_id,source_key,filename,content_type,kind,size,sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [randomUUID(), input.id, a.id, a.key, a.filename, a.contentType, a.kind, a.size, a.sha256],
    );
  await changed(
    c,
    {
      id: input.id,
      organization_id: actor.organizationId,
      actor_id: actor.id,
      source_page_id: input.sourcePageId,
    },
    "page.template_clone_started",
    input.commandId,
    actor,
  );
  await c.query("SELECT pg_notify('polka_file_jobs',$1)", [input.id]);
}
export async function cloneStatus(c: PoolClient, row: CloneBatch) {
  const r = (
    await c.query<{ total: number; done: number }>(
      "SELECT count(*)::int AS total,count(*) FILTER(WHERE state='ready')::int AS done FROM file_clone_items WHERE batch_id=$1",
      [row.id],
    )
  ).rows[0]!;
  return TemplateCloneSchema.parse({
    cloneId: row.id,
    state: row.state,
    totalAssets: r.total,
    completedAssets: r.done,
    page: row.state === "published" ? { id: row.page_id, version: 1 } : null,
    error: row.error_code,
  });
}
export async function renewClone(c: PoolClient, actor: Actor, row: CloneBatch) {
  const next = (
    await c.query<CloneBatch>(
      `UPDATE file_clone_batches SET session_id=$2,auth_expires_at=$3,state=CASE WHEN state='paused' THEN CASE WHEN EXISTS(SELECT 1 FROM file_clone_items WHERE batch_id=$1 AND state<>'ready') THEN 'copying' ELSE 'ready' END ELSE state END,updated_at=now() WHERE id=$1 RETURNING *`,
      [row.id, actor.sessionId ?? null, new Date(actor.expiresAt)],
    )
  ).rows[0]!;
  if (row.expires_at.getTime() <= Date.now() && !["published", "failed", "cancelled"].includes(row.state)) {
    await c.query("UPDATE file_clone_batches SET state='failed',error_code='expired' WHERE id=$1", [row.id]);
    next.state = "failed";
    next.error_code = "expired";
    await changed(c, next, "page.template_clone_expired");
  }
  if (row.state === "paused" && next.state !== "failed")
    await changed(c, next, "page.template_clone_resumed", randomUUID(), actor);
  await c.query("SELECT pg_notify('polka_file_jobs',$1)", [row.id]);
  return next;
}
// Call only inside shared page creation after the page row exists, with guarded/locked batch.
export async function publishCloneAssets(c: PoolClient, actor: Actor, row: CloneBatch, commandId: string) {
  const items = (
    await c.query<Item>("SELECT * FROM file_clone_items WHERE batch_id=$1 ORDER BY id FOR UPDATE", [row.id])
  ).rows;
  if (!items.length || items.some((i) => i.state !== "ready" || !i.object_key || !i.scanner_engine))
    throw new DomainError("clone_not_ready", 409, "Вложения ещё проверяются");
  for (const i of items) {
    await requireCurrentAsset(c, row, i);
    await c.query(
      "INSERT INTO uploads(id,organization_id,page_id,actor_id,object_key,filename,content_type,size,expected_sha256,actual_sha256,scanner_engine,state) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,'available')",
      [
        i.id,
        actor.organizationId,
        row.page_id,
        actor.id,
        i.object_key,
        i.filename,
        i.content_type,
        i.size,
        i.sha256,
        i.scanner_engine,
      ],
    );
    await journal(c, {
      organizationId: actor.organizationId,
      actor,
      action: "file.template_cloned",
      objectType: "upload",
      objectId: i.id,
      correlationId: commandId,
    });
  }
  await c.query(
    "UPDATE file_clone_batches SET state='published',updated_at=now() WHERE id=$1 AND state='ready'",
    [row.id],
  );
  return new Map(items.map((i) => [i.source_id, i.id]));
}
export async function readyCloneReferences(c: PoolClient, row: CloneBatch) {
  const items = (
    await c.query<Item>("SELECT * FROM file_clone_items WHERE batch_id=$1 ORDER BY id FOR SHARE", [row.id])
  ).rows;
  if (!items.length || items.some((i) => i.state !== "ready"))
    throw new DomainError("clone_not_ready", 409, "Вложения ещё проверяются");
  for (const item of items) await requireCurrentAsset(c, row, item);
  return new Map(items.map((i) => [i.source_id, i.id]));
}
async function requireCurrentAsset(c: PoolClient, batch: CloneBatch, item: Item) {
  const row = (
    await c.query(
      "SELECT 1 FROM uploads WHERE id=$1 AND organization_id=$2 AND page_id=$3 AND object_key=$4 AND state='available' AND actual_sha256=$5 AND content_type=$6 AND size=$7 FOR SHARE",
      [
        item.source_id,
        batch.organization_id,
        batch.source_page_id,
        item.source_key,
        item.sha256,
        item.content_type,
        item.size,
      ],
    )
  ).rows[0];
  if (!row) throw new DomainError("template_source_changed", 409, "Вложение источника больше недоступно");
}
const jobActor = (row: CloneBatch): Actor => ({
  id: row.actor_id,
  organizationId: row.organization_id,
  expiresAt: row.auth_expires_at.getTime(),
  ...(row.session_id ? { sessionId: row.session_id } : {}),
  globalRole: "user",
  accountType: "internal",
});
async function failBatch(row: CloneBatch, e: unknown) {
  const code =
    e instanceof DomainError
      ? e.status === 401
        ? null
        : e.code === "template_source_changed"
          ? "source_changed"
          : "access"
      : null;
  if (!(e instanceof DomainError)) throw e;
  await transaction(async (c) => {
    const updated = (
      await c.query<CloneBatch>(
        "UPDATE file_clone_batches SET state=$2,error_code=$3,updated_at=now() WHERE id=$1 AND state IN ('copying','ready','paused') AND session_id IS NOT DISTINCT FROM $4 AND auth_expires_at=$5 RETURNING *",
        [
          row.id,
          e.status === 401 ? "paused" : "failed",
          code,
          row.session_id,
          row.auth_stamp ?? row.auth_expires_at.toISOString(),
        ],
      )
    ).rows[0];
    if (updated)
      await changed(
        c,
        updated,
        e.status === 401 ? "page.template_clone_paused" : "page.template_clone_failed",
      );
  });
}
export async function processTemplateAsset(store: StoragePort, scanner: ScannerPort) {
  const candidates = (
    await pool.query<CloneBatch>(
      `SELECT b.*,b.auth_expires_at::text AS auth_stamp FROM file_clone_batches b WHERE b.state='copying' AND EXISTS(SELECT 1 FROM file_clone_items i WHERE i.batch_id=b.id AND i.state<>'ready' AND (i.lease_until IS NULL OR i.lease_until<now()) AND (i.retry_at IS NULL OR i.retry_at<=now())) ORDER BY b.created_at,b.id LIMIT 5`,
    )
  ).rows;
  for (const candidate of candidates) {
    let claim: { batch: CloneBatch; item: Item; key: string; token: string } | null = null;
    try {
      claim = await transaction(async (c) => {
        await guardCloneBatch(c, jobActor(candidate), candidate);
        const batch = await getCloneBatch(c, jobActor(candidate), candidate.id, true);
        if (batch.state !== "copying") return null;
        if (batch.expires_at.getTime() <= Date.now()) {
          await c.query("UPDATE file_clone_batches SET state='failed',error_code='expired' WHERE id=$1", [
            batch.id,
          ]);
          await changed(c, batch, "page.template_clone_expired");
          return null;
        }
        const item = (
          await c.query<Item>(
            "SELECT * FROM file_clone_items WHERE batch_id=$1 AND state<>'ready' AND (lease_until IS NULL OR lease_until<now()) AND (retry_at IS NULL OR retry_at<=now()) ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1",
            [batch.id],
          )
        ).rows[0];
        if (!item) return null;
        await requireCurrentAsset(c, batch, item);
        const token = randomUUID(),
          key = `${batch.organization_id}/pages/${batch.page_id}/clone/${item.id}/${token}`;
        await c.query("INSERT INTO file_clone_attempts(token,item_id,object_key) VALUES($1,$2,$3)", [
          token,
          item.id,
          key,
        ]);
        await c.query(
          "UPDATE file_clone_items SET state='copying',lease_token=$2,lease_until=now()+interval '240 seconds',attempts=attempts+1 WHERE id=$1",
          [item.id, token],
        );
        return { batch, item: { ...item, attempts: item.attempts + 1 }, key, token };
      });
    } catch (e) {
      await failBatch(candidate, e);
      continue;
    }
    if (!claim) continue;
    const { batch, item, key, token } = claim;
    try {
      await store.copy(item.source_key, key);
      const bytes = await store.bytes(key),
        rejected = inspectBytes(bytes, item.content_type, Number(item.size), item.sha256);
      const verdict = rejected ? null : await scanner.scan(bytes);
      await transaction(async (c) => {
        await guardCloneBatch(c, jobActor(batch), batch);
        const current = await getCloneBatch(c, jobActor(batch), batch.id, true);
        const held = (
          await c.query<Item>(
            "SELECT * FROM file_clone_items WHERE id=$1 AND lease_token=$2 AND lease_until>now() FOR UPDATE",
            [item.id, token],
          )
        ).rows[0];
        if (!held || current.state !== "copying") return;
        await requireCurrentAsset(c, current, item);
        if (rejected || !verdict?.clean) {
          await c.query(
            "UPDATE file_clone_batches SET state='failed',error_code=$2,updated_at=now() WHERE id=$1",
            [batch.id, rejected ?? "malware"],
          );
          await c.query(
            "UPDATE file_clone_items SET state='pending',lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2",
            [item.id, token],
          );
        } else {
          await c.query(
            "UPDATE file_clone_items SET state='ready',object_key=$3,scanner_engine=$4,lease_token=NULL,lease_until=NULL,retry_at=NULL WHERE id=$1 AND lease_token=$2",
            [item.id, token, key, verdict.engine],
          );
          await c.query(
            "UPDATE file_clone_batches SET state=CASE WHEN EXISTS(SELECT 1 FROM file_clone_items WHERE batch_id=$1 AND state<>'ready') THEN 'copying' ELSE 'ready' END,updated_at=now() WHERE id=$1",
            [batch.id],
          );
        }
        await changed(
          c,
          current,
          rejected || !verdict?.clean ? "page.template_clone_rejected" : "page.template_clone_asset_verified",
        );
      });
    } catch (e) {
      if (e instanceof DomainError) await failBatch(batch, e);
      await pool.query(
        "UPDATE file_clone_items SET state='pending',lease_token=NULL,lease_until=NULL,retry_at=now()+($3::int*interval '1 second') WHERE id=$1 AND lease_token=$2",
        [item.id, token, Math.min(1800, 5 * 2 ** Math.min(item.attempts, 9))],
      );
      console.error("template_asset_retry");
    }
    return true;
  }
  return false;
}
// Repeated removal covers a timed-out S3 copy's late side effect. Chosen/published keys are excluded.
export async function cleanupTemplateAssets(store: StoragePort) {
  await transaction(async (c) => {
    const expired = (
      await c.query<CloneBatch>(
        "UPDATE file_clone_batches SET state='failed',error_code='expired',updated_at=now() WHERE id IN (SELECT id FROM file_clone_batches WHERE state IN ('copying','paused','ready') AND expires_at<=now() ORDER BY expires_at LIMIT 50 FOR UPDATE SKIP LOCKED) RETURNING *",
      )
    ).rows;
    for (const row of expired) await changed(c, row, "page.template_clone_expired");
  });
  const attempts = (
    await pool.query<{ token: string; object_key: string }>(
      `SELECT a.token,a.object_key FROM file_clone_attempts a JOIN file_clone_items i ON i.id=a.item_id JOIN file_clone_batches b ON b.id=i.batch_id WHERE a.cleanup_after<=now() AND (b.state IN ('failed','cancelled') OR (i.object_key IS DISTINCT FROM a.object_key AND (i.lease_token IS DISTINCT FROM a.token OR i.lease_until<now()))) AND NOT EXISTS(SELECT 1 FROM uploads u WHERE u.object_key=a.object_key) ORDER BY a.cleanup_after,a.token LIMIT 50`,
    )
  ).rows;
  for (const a of attempts) {
    await store.remove(a.object_key);
    await pool.query("UPDATE file_clone_attempts SET cleanup_after=now()+interval '1 hour' WHERE token=$1", [
      a.token,
    ]);
    await pool.query(
      "DELETE FROM file_clone_attempts WHERE token=$1 AND created_at<now()-interval '7 days'",
      [a.token],
    );
  }
  return attempts.length;
}
