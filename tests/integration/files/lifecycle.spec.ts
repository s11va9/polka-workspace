import { test, expect, afterAll } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { FileRecordSchema, FileUploadTicketSchema, TaskCardSchema } from "@polka/contracts";
import {
  createS3Storage,
  createClamAvScanner,
  type StoragePort,
} from "../../../packages/file-storage/src/index.js";
import {
  processFile,
  cleanupOrphanUploads,
} from "../../../packages/file-storage/src/application/lifecycle.js";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../../helpers.js";
const store = createS3Storage({
    ...process.env,
    S3_PUBLIC_ENDPOINT: process.env.S3_ENDPOINT ?? "http://minio:9000",
  }),
  scanner = createClamAvScanner({
    ...process.env,
    CLAMAV_HOST: process.env.CLAMAV_TEST_HOST ?? "file-clamav",
  });
afterAll(async () => {
  store.close();
  await pool.end();
});
async function upload(
  jwt: string,
  projectId: string,
  taskId: string | null,
  bytes: Buffer,
  checksum?: string,
) {
  const intent = command({
    projectId,
    taskId,
    filename: "Командный файл.txt",
    contentType: "text/plain",
    size: bytes.length,
    sha256: checksum ?? createHash("sha256").update(bytes).digest("hex"),
  });
  const response = await request("/api/v1/uploads", jwt, "POST", intent);
  expect(response.status).toBe(201);
  const ticket = FileUploadTicketSchema.parse(await response.json()),
    parts = [];
  for (const part of ticket.parts) {
    const url = new URL(part.url),
      endpoint = new URL(process.env.S3_ENDPOINT ?? "http://minio:9000");
    // Preserve signed Host; check contour's public localhost:8333 is not directly reachable from container.
    const { request: putRequest } = await import("node:http");
    const result = await new Promise<{ status: number; etag: string }>((resolve, reject) => {
      const req = putRequest(
        {
          hostname: endpoint.hostname,
          port: endpoint.port,
          path: url.pathname + url.search,
          method: "PUT",
          headers: { Host: url.host, "Content-Length": bytes.length },
        },
        (r) => {
          r.resume();
          r.on("end", () => resolve({ status: r.statusCode ?? 0, etag: String(r.headers.etag ?? "") }));
        },
      );
      req.on("error", reject);
      req.end(bytes);
    });
    expect(result.status).toBe(200);
    parts.push({ partNumber: part.partNumber, etag: result.etag });
  }
  const finish = command({ parts }, ticket.file.version);
  const completed = await request(`/api/v1/uploads/${ticket.file.id}/complete`, jwt, "POST", finish);
  expect(completed.status).toBe(201);
  return FileRecordSchema.parse(await completed.json());
}
async function reach(id: string, state: string) {
  for (let i = 0; i < 30; i++) {
    const row = (await pool.query("SELECT * FROM uploads WHERE id=$1", [id])).rows[0]!;
    if (row.state === state) return row;
    await processFile(store, scanner);
  }
  throw new Error("file_state_not_reached");
}
async function cleanup(projectId: string) {
  for (const r of (
    await pool.query("SELECT object_key,upload_id FROM uploads WHERE project_id=$1", [projectId])
  ).rows) {
    if (r.upload_id) await store.abort(r.object_key, r.upload_id);
    await store.remove(r.object_key);
  }
  await dropScratchProject(projectId, pool);
}
test("real ClamAV clean/EICAR, fail-closed unavailable scanner, checksum, private download and current ACL", async () => {
  const p = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
      ],
      undefined,
      pool,
    ),
    jwt = await token();
  try {
    const task = TaskCardSchema.parse(
        await (
          await request(
            "/api/v1/tasks",
            jwt,
            "POST",
            command({ projectId: p.projectId, title: "Материалы задачи" }),
          )
        ).json(),
      ),
      bytes = Buffer.from("Материалы для команды\n");
    const file = await upload(jwt, p.projectId, task.id, bytes);
    expect((await request(`/api/v1/uploads/${file.id}/content`, jwt)).status).toBe(409);
    await processFile(store, createClamAvScanner({ CLAMAV_HOST: "127.0.0.1", CLAMAV_PORT: "1" }));
    let row = (await pool.query("SELECT state,retry_at FROM uploads WHERE id=$1", [file.id])).rows[0]!;
    expect(row.state).toBe("pending_scan");
    expect(row.retry_at).not.toBeNull();
    expect((await request(`/api/v1/uploads/${file.id}/content`, jwt)).status).toBe(409);
    await pool.query("UPDATE uploads SET retry_at=NULL WHERE id=$1", [file.id]);
    row = await reach(file.id, "available");
    expect(row.scanner_engine).toMatch(/^\d+\.\d+\.\d+\/\d+$/);
    const download = await request(`/api/v1/uploads/${file.id}/content`, jwt);
    expect(download.status).toBe(200);
    expect(Buffer.from(await download.arrayBuffer())).toEqual(bytes);
    expect(download.headers.get("cache-control")).toBe("private, no-store");
    expect(download.headers.get("content-disposition")).toContain("attachment;");
    expect(download.headers.get("x-content-type-options")).toBe("nosniff");
    const bob = await token("bob");
    expect((await request(`/api/v1/uploads/${file.id}/content`, bob)).status).toBe(200);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      p.projectId,
      FIXTURES.bob,
    ]);
    expect((await request(`/api/v1/uploads/${file.id}/content`, bob)).status).toBe(404);
    expect((await request(`/api/v1/uploads?projectId=${p.projectId}&taskId=${task.id}`, bob)).status).toBe(
      404,
    );
    const eicar = Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*");
    const malware = await upload(jwt, p.projectId, task.id, eicar);
    const infected = await reach(malware.id, "quarantined");
    expect(infected.rejection).toBe("malware");
    expect((await request(`/api/v1/uploads/${malware.id}/content`, jwt)).status).toBe(409);
    const wrong = await upload(jwt, p.projectId, task.id, bytes, "0".repeat(64));
    expect((await reach(wrong.id, "quarantined")).rejection).toBe("checksum");
    await processFile(store, scanner); // Purge quarantine asynchronously, with metadata retained.
    const intent = { commandId: randomUUID(), expectedVersion: row.version };
    const deleted = await request(`/api/v1/uploads/${file.id}/delete`, jwt, "POST", intent);
    expect(deleted.status).toBe(201);
    expect((await deleted.json()).state).toBe("deleting");
    const replay = await request(`/api/v1/uploads/${file.id}/delete`, jwt, "POST", intent);
    expect(replay.status).toBe(201);
    expect((await replay.json()).state).toBe("deleting");
    expect((await request(`/api/v1/uploads/${file.id}/content`, jwt)).status).toBe(409);
    await reach(file.id, "deleted");
    expect(await store.head(`pending/${p.projectId}/${file.id}`)).toBeNull();
  } finally {
    await cleanup(p.projectId);
  }
}, 60000);
test("abort, expired scan lease recovery and orphan multipart cleanup use actual MinIO without holding SQL", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool),
    jwt = await token();
  let unknownId: string | undefined;
  try {
    const bytes = Buffer.from("Чистый файл\n");
    const ticket = FileUploadTicketSchema.parse(
      await (
        await request(
          "/api/v1/uploads",
          jwt,
          "POST",
          command({
            projectId: p.projectId,
            taskId: null,
            filename: "отмена.txt",
            contentType: "text/plain",
            size: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
          }),
        )
      ).json(),
    );
    const aborted = await request(`/api/v1/uploads/${ticket.file.id}/abort`, jwt, "POST", {
      commandId: randomUUID(),
      expectedVersion: ticket.file.version,
    });
    expect(aborted.status).toBe(201);
    await reach(ticket.file.id, "aborted");
    expect(await store.head(`pending/${p.projectId}/${ticket.file.id}`)).toBeNull();
    const file = await upload(jwt, p.projectId, null, bytes);
    await pool.query(
      "UPDATE uploads SET state='scanning',lease_token=$2,lease_until=now()-interval '1 second' WHERE id=$1",
      [file.id, randomUUID()],
    );
    await reach(file.id, "available");
    // Crash after init but before ID adoption: key exists in manifest, this MPU ID does not.
    const unknownKey = `pending/${p.projectId}/${ticket.file.id}`;
    unknownId = await store.create(unknownKey, "text/plain");
    const part = (await store.ticket(unknownKey, unknownId, bytes.length))[0]!;
    expect((await fetch(part.url, { method: "PUT", body: bytes })).status).toBe(200);
    await pool.query("UPDATE uploads SET updated_at=now()-interval '25 hours' WHERE id=$1", [ticket.file.id]);
    // Accelerate age only; exact-key listing and abort use real MinIO.
    const listed: StoragePort = {
      ...store,
      orphanUploads: (_before, key) => store.orphanUploads(new Date(Date.now() + 1000), key),
    };
    expect(await cleanupOrphanUploads(listed)).toBeGreaterThanOrEqual(1);
    expect(
      (await store.orphanUploads(new Date(Date.now() + 1000), unknownKey)).some(
        (x) => x.uploadId === unknownId,
      ),
    ).toBe(false);
    expect(await cleanupOrphanUploads(listed)).toBe(0);
  } finally {
    await cleanup(p.projectId);
  }
}, 60000);
