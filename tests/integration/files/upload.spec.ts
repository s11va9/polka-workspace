import { test, expect, afterAll } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { authenticate } from "../../../packages/identity-port/src/index.js";
import { createS3Storage, type StoragePort } from "../../../packages/file-storage/src/index.js";
import { FileUploadIntentSchema, FileCompleteIntentSchema, TaskCardSchema } from "@polka/contracts";
import {
  startUpload,
  completeUpload,
} from "../../../apps/api/src/modules/files/application/upload.use-case.js";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../../helpers.js";
const store = createS3Storage({
  ...process.env,
  S3_PUBLIC_ENDPOINT: process.env.S3_ENDPOINT ?? "http://minio:9000",
});
afterAll(async () => {
  store.close();
  await pool.end();
});
const bytes = Buffer.from("Согласованный документ команды\n");
const intent = (projectId: string, taskId: string | null) =>
  FileUploadIntentSchema.parse({
    commandId: randomUUID(),
    payload: {
      projectId,
      taskId,
      filename: "notes.txt",
      contentType: "text/plain",
      size: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
  });
async function cleanup(projectId: string) {
  const rows = (
    await pool.query<{ object_key: string; upload_id: string | null }>(
      "SELECT object_key,upload_id FROM uploads WHERE project_id=$1",
      [projectId],
    )
  ).rows;
  for (const row of rows) {
    if (row.upload_id) await store.abort(row.object_key, row.upload_id);
    await store.remove(row.object_key);
  }
  await dropScratchProject(projectId, pool);
}
test("durable upload intent, no SQL lock across S3, failure after object commit, exact retry and frozen result", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool),
    jwt = await token(),
    actor = await authenticate(jwt);
  const task = TaskCardSchema.parse(
    await (
      await request("/api/v1/tasks", jwt, "POST", command({ projectId: p.projectId, title: "Файл команды" }))
    ).json(),
  );
  let trigger = false;
  try {
    const input = intent(p.projectId, task.id),
      ticket = await startUpload(store, actor, input);
    expect(ticket.file.state).toBe("pending");
    expect(ticket.file.version).toBe(2);
    const again = await startUpload(store, actor, input);
    expect(again.file.id).toBe(ticket.file.id);
    await expect(
      startUpload(store, actor, { ...input, payload: { ...input.payload, filename: "another.txt" } }),
    ).rejects.toMatchObject({ code: "idempotency_conflict" });
    expect(
      Number(
        (await pool.query("SELECT count(*) FROM uploads WHERE project_id=$1", [p.projectId])).rows[0]!.count,
      ),
    ).toBe(1);
    const put = await fetch(ticket.parts[0]!.url, { method: "PUT", body: bytes });
    expect(put.status).toBe(200);
    const complete = FileCompleteIntentSchema.parse({
      commandId: randomUUID(),
      expectedVersion: ticket.file.version,
      payload: { parts: [{ partNumber: 1, etag: put.headers.get("etag")! }] },
    });
    let entered!: () => void, unblock!: () => void;
    const waiting = new Promise<void>((resolve) => (entered = resolve)),
      gate = new Promise<void>((resolve) => (unblock = resolve));
    const delayed: StoragePort = {
      ...store,
      async complete(key, id, parts) {
        const result = await store.complete(key, id, parts);
        entered();
        await gate;
        return result;
      },
    };
    const pending = completeUpload(delayed, actor, ticket.file.id, complete);
    try {
      await waiting;
      // S3 has completed while the application is gated. NOWAIT proves the SQL row is not held.
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT id FROM uploads WHERE id=$1 FOR UPDATE NOWAIT", [ticket.file.id]);
        await client.query("ROLLBACK");
      } finally {
        client.release();
      }
      await expect(completeUpload(store, actor, ticket.file.id, complete)).rejects.toMatchObject({
        code: "conflict",
      });
      await pool.query(
        `CREATE FUNCTION polka_file_test_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'file test SQL fault'; END $$; CREATE TRIGGER polka_file_fault BEFORE UPDATE ON uploads FOR EACH ROW WHEN(NEW.id='${ticket.file.id}'::uuid AND NEW.state='pending_scan') EXECUTE FUNCTION polka_file_test_fault();`,
      );
      trigger = true;
    } finally {
      unblock();
    }
    await expect(pending).rejects.toThrow("file test SQL fault");
    await pool.query("DROP TRIGGER polka_file_fault ON uploads; DROP FUNCTION polka_file_test_fault()");
    trigger = false;
    const result = await completeUpload(store, actor, ticket.file.id, complete);
    expect(result.state).toBe("pending_scan");
    expect(result.version).toBe(3);
    expect(await completeUpload(store, actor, ticket.file.id, complete)).toEqual(result);
    expect(Buffer.from(await store.bytes(`pending/${p.projectId}/${ticket.file.id}`))).toEqual(bytes);
    expect(
      Number(
        (
          await pool.query("SELECT count(*) FROM audit_log WHERE object_id=$1 AND action LIKE 'file.%'", [
            ticket.file.id,
          ])
        ).rows[0]!.count,
      ),
    ).toBe(3);
    expect(
      Number(
        (
          await pool.query("SELECT count(*) FROM outbox_events WHERE event->>'aggregateId'=$1", [
            ticket.file.id,
          ])
        ).rows[0]!.count,
      ),
    ).toBe(3);
  } finally {
    if (trigger)
      await pool.query("DROP TRIGGER polka_file_fault ON uploads; DROP FUNCTION polka_file_test_fault()");
    await cleanup(p.projectId);
  }
});
test("upload replay rechecks current source ACL, owner and archived project before any S3 request", async () => {
  const p = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    pool,
  );
  try {
    const alice = await authenticate(await token()),
      bob = await authenticate(await token("bob")),
      eve = await authenticate(await token("eve"));
    const input = intent(p.projectId, null),
      ticket = await startUpload(store, bob, input);
    const forbidden: StoragePort = {
      ...store,
      async create() {
        throw new Error("unexpected S3 I/O");
      },
      async ticket() {
        throw new Error("unexpected S3 I/O");
      },
      async complete() {
        throw new Error("unexpected S3 I/O");
      },
    };
    await expect(startUpload(forbidden, eve, input)).rejects.toMatchObject({ status: 404 });
    const complete = FileCompleteIntentSchema.parse({
      commandId: randomUUID(),
      expectedVersion: ticket.file.version,
      payload: { parts: [{ partNumber: 1, etag: "test" }] },
    });
    await expect(completeUpload(forbidden, alice, ticket.file.id, complete)).rejects.toMatchObject({
      status: 404,
    });
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      p.projectId,
      FIXTURES.bob,
    ]);
    await expect(startUpload(forbidden, bob, input)).rejects.toMatchObject({ status: 404 });
    await pool.query("UPDATE projects SET archived_at=now() WHERE id=$1", [p.projectId]);
    await expect(startUpload(forbidden, alice, intent(p.projectId, null))).rejects.toMatchObject({
      status: 403,
    });
  } finally {
    await cleanup(p.projectId);
  }
});
