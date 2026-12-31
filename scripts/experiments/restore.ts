import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pool, transaction } from "@polka/db";
import { loadDocument, compactDocument } from "@polka/document-storage";
import { TaskCardSchema, FileUploadTicketSchema } from "@polka/contracts";
import { createS3Storage, createClamAvScanner } from "../../packages/file-storage/src/index.js";
import { processFile } from "../../packages/file-storage/src/application/lifecycle.js";
import {
  token,
  request,
  command,
  scratchProject,
  collab,
  insertDocumentProbe,
  durable,
  waitFor,
  FIXTURES,
} from "../../tests/helpers.js";
import { S3Client, PutBucketTaggingCommand, GetBucketTaggingCommand } from "@aws-sdk/client-s3";
const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT ?? "http://minio:9000",
  forcePathStyle: true,
  region: "us-east-1",
  credentials: { accessKeyId: process.env.S3_ACCESS_KEY!, secretAccessKey: process.env.S3_SECRET_KEY! },
});
const statePath = ".local/evidence/restore-state.json";
const store = createS3Storage({
  ...process.env,
  S3_PUBLIC_ENDPOINT: process.env.S3_ENDPOINT ?? "http://minio:9000",
});
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function requireOk(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
async function readDocument(pageId: string) {
  const client = await pool.connect();
  try {
    const loaded = await loadDocument(client, pageId);
    try {
      return {
        seq: Number(loaded.seq),
        hash: hash(Buffer.from(JSON.stringify(loaded.document.getXmlFragment("default").toJSON()))),
      };
    } finally {
      loaded.document.destroy();
    }
  } finally {
    client.release();
  }
}
try {
  if (process.argv[2] === "prepare") {
    const f = await scratchProject([[FIXTURES.alice, "manager"]], "F037 — документ восстановления"),
      jwt = await token();
    const intent = command({ projectId: f.projectId, title: "F037 — сохранённая задача" });
    const created = await request("/api/v1/tasks", jwt, "POST", intent);
    requireOk(created.status === 201, "task_create");
    const task = TaskCardSchema.parse(await created.json());
    const socket = await collab(jwt, f.pageId);
    try {
      insertDocumentProbe(socket.provider.document, "Первая подтверждённая правка F037");
      await waitFor(() => Promise.resolve(!socket.provider.hasUnsyncedChanges));
      await durable(socket.provider);
      insertDocumentProbe(socket.provider.document, "Вторая подтверждённая правка F037");
      await waitFor(() => Promise.resolve(!socket.provider.hasUnsyncedChanges));
      await durable(socket.provider);
    } finally {
      socket.close();
    }
    const document = await readDocument(f.pageId);
    requireOk(document.seq >= 2, "two_durable_updates_required");
    const bytes = Buffer.from("ПОЛКА: файл настоящего восстановления\n".repeat(4096));
    const start = await request(
      "/api/v1/uploads",
      jwt,
      "POST",
      command({
        projectId: f.projectId,
        taskId: task.id,
        filename: "restore-proof.txt",
        contentType: "text/plain",
        size: bytes.length,
        sha256: hash(bytes),
      }),
    );
    requireOk(start.status === 201, "upload_start");
    const ticket = FileUploadTicketSchema.parse(await start.json()),
      parts = [];
    for (const part of ticket.parts) {
      const put = await fetch(part.url, { method: "PUT", body: bytes });
      requireOk(put.status === 200, "actual_s3_upload");
      parts.push({ partNumber: part.partNumber, etag: put.headers.get("etag")! });
    }
    const finished = await request(
      `/api/v1/uploads/${ticket.file.id}/complete`,
      jwt,
      "POST",
      command({ parts }, ticket.file.version),
    );
    requireOk(finished.status === 201, "upload_complete");
    const scanner = createClamAvScanner(process.env);
    await waitFor(async () => {
      await processFile(store, scanner);
      return (
        (await pool.query("SELECT state FROM uploads WHERE id=$1", [ticket.file.id])).rows[0]?.state ===
        "available"
      );
    }, 60000);
    const row = (await pool.query("SELECT object_key FROM uploads WHERE id=$1", [ticket.file.id])).rows[0]!;
    const value = {
      ...f,
      taskId: task.id,
      intent,
      document,
      fileId: ticket.file.id,
      objectKey: row.object_key,
      fileSha256: hash(bytes),
      fileBytes: bytes.length,
      confirmedAt: new Date().toISOString(),
    };
    await writeFile(statePath, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
    console.log(
      JSON.stringify({
        prepared: true,
        durableUpdates: document.seq,
        fileBytes: bytes.length,
        scannedReady: true,
      }),
    );
  } else if (process.argv[2] === "checkpoint-tail") {
    const s = JSON.parse(await readFile(statePath, "utf8")) as {
      pageId: string;
      document: { seq: number; hash: string };
      confirmedAt: string;
      checkpointSeq?: number;
      counts?: Record<string, number>;
    };
    requireOk(!s.checkpointSeq, "checkpoint_already_prepared");
    const result = await transaction((c) => compactDocument(c, s.pageId, { minUpdates: 1, minBytes: 0 }));
    requireOk(result && result.pruned >= 2, "actual_checkpoint_required");
    const socket = await collab(await token(), s.pageId);
    try {
      insertDocumentProbe(socket.document, "Правка после checkpoint F037");
      await waitFor(() => Promise.resolve(!socket.provider.hasUnsyncedChanges));
      await durable(socket.provider);
    } finally {
      socket.close();
    }
    s.document = await readDocument(s.pageId);
    s.checkpointSeq = Number(result.seq);
    requireOk(s.document.seq > s.checkpointSeq, "tail_after_checkpoint");
    s.counts = {};
    for (const table of [
      "tasks",
      "pages",
      "users",
      "project_members",
      "uploads",
      "document_checkpoints",
      "document_updates",
      "idempotency_records",
    ])
      s.counts[table] = (await pool.query("SELECT count(*)::int AS n FROM " + table)).rows[0].n;
    await s3.send(
      new PutBucketTaggingCommand({
        Bucket: process.env.S3_BUCKET!,
        Tagging: { TagSet: [{ Key: "polka-recovery", Value: "F037" }] },
      }),
    );
    s.confirmedAt = new Date().toISOString();
    await writeFile(statePath, JSON.stringify(s, null, 2) + "\n", { mode: 0o600 });
    console.log(
      JSON.stringify({
        checkpointSeq: s.checkpointSeq,
        tailSeq: s.document.seq,
        prunedUpdates: result.pruned,
        businessTableCounts: s.counts,
        minioBucketTag: true,
      }),
    );
  } else if (process.argv[2] === "verify") {
    const s = JSON.parse(await readFile(statePath, "utf8")) as {
      projectId: string;
      pageId: string;
      taskId: string;
      intent: unknown;
      document: { seq: number; hash: string };
      fileId: string;
      objectKey: string;
      fileSha256: string;
      fileBytes: number;
      confirmedAt: string;
      checkpointSeq: number;
      counts: Record<string, number>;
    };
    await waitFor(
      () =>
        fetch(process.env.TEST_OIDC_URL!)
          .then((r) => r.ok)
          .catch(() => false),
      120000,
    );
    for (const [table, count] of Object.entries(s.counts)) {
      requireOk(
        [
          "tasks",
          "pages",
          "users",
          "project_members",
          "uploads",
          "document_checkpoints",
          "document_updates",
          "idempotency_records",
        ].includes(table),
        "unknown_count_table",
      );
      requireOk(
        (await pool.query("SELECT count(*)::int AS n FROM " + table)).rows[0].n === count,
        "restored_count_" + table,
      );
    }
    requireOk(
      Number(
        (await pool.query("SELECT seq FROM document_checkpoints WHERE page_id=$1", [s.pageId])).rows[0]?.seq,
      ) === s.checkpointSeq,
      "restored_checkpoint",
    );
    const tags = await s3.send(new GetBucketTaggingCommand({ Bucket: process.env.S3_BUCKET! }));
    requireOk(
      tags.TagSet?.some((t) => t.Key === "polka-recovery" && t.Value === "F037"),
      "minio_bucket_metadata",
    );
    const jwt = await token(),
      eve = await token("eve");
    const replay = await request("/api/v1/tasks", jwt, "POST", s.intent);
    requireOk(
      replay.status === 201 && TaskCardSchema.parse(await replay.json()).id === s.taskId,
      "restored_command_receipt",
    );
    requireOk((await request(`/api/v1/tasks/${s.taskId}`, eve)).status === 404, "task_acl");
    const document = await readDocument(s.pageId);
    requireOk(document.seq === s.document.seq && document.hash === s.document.hash, "document_durable_bytes");
    const socket = await collab(jwt, s.pageId);
    try {
      await waitFor(() => Promise.resolve(socket.provider.synced));
      requireOk(
        hash(Buffer.from(JSON.stringify(socket.provider.document.getXmlFragment("default").toJSON()))) ===
          s.document.hash,
        "reconnected_crdt_content",
      );
    } finally {
      socket.close();
    }
    const file = await request(`/api/v1/uploads/${s.fileId}/content`, jwt);
    requireOk(file.status === 200, "ready_attachment_gateway");
    const bytes = new Uint8Array(await file.arrayBuffer());
    requireOk(bytes.length === s.fileBytes && hash(bytes) === s.fileSha256, "restored_attachment_checksum");
    requireOk((await request(`/api/v1/uploads/${s.fileId}/content`, eve)).status === 404, "attachment_acl");
    const anonymous = await fetch(`${process.env.S3_ENDPOINT}/${process.env.S3_BUCKET}/${s.objectKey}`);
    requireOk(anonymous.status === 403, "restored_bucket_private");
    const count = (await pool.query("SELECT count(*)::int AS n FROM tasks WHERE id=$1", [s.taskId])).rows[0]
      .n;
    requireOk(count === 1, "receipt_replay_no_duplicate");
    console.log(
      JSON.stringify({
        restored: true,
        businessTableCounts: s.counts,
        checkpointSeq: s.checkpointSeq,
        minioBucketMetadata: true,
        idempotencyReceipt: true,
        taskAclDenied: true,
        durableUpdates: document.seq,
        documentBytesUnchanged: true,
        collabReload: true,
        attachmentBytes: bytes.length,
        attachmentSha256: s.fileSha256,
        attachmentAclDenied: true,
        anonymousBucketDenied: true,
        confirmedBeforeCut: s.confirmedAt,
        observedAt: new Date().toISOString(),
      }),
    );
  } else {
    throw new Error("Expected prepare or verify");
  }
} finally {
  s3.destroy();
  store.close();
  await pool.end();
}
