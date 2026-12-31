import { test, expect, afterAll } from "vitest";
import { createHash } from "node:crypto";
import { pool, schemaDrift } from "@polka/db";
import { FileUploadTicketSchema, FileRecordSchema, FilePageSchema, PageResultSchema } from "@polka/contracts";
import { createS3Storage } from "../../../packages/file-storage/src/index.js";
import { uploads } from "../../../apps/api/src/modules/files/infrastructure/schema.js";
import {
  token,
  request,
  command,
  waitFor,
  scratchProject,
  dropScratchProject,
  FIXTURES,
} from "../../helpers.js";
const store = createS3Storage({
  ...process.env,
  S3_PUBLIC_ENDPOINT: process.env.S3_ENDPOINT ?? "http://minio:9000",
});
afterAll(async () => {
  store.close();
  await pool.end();
});
test("page file schema matches applied SQL", async () =>
  expect(await schemaDrift(uploads, pool)).toEqual([]));
test("personal file is scanned, source-bound, survives page moves, and denies foreign/currently revoked readers", async () => {
  const alice = await token(),
    bob = await token("bob"),
    p = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]);
  const created = PageResultSchema.parse(
    await (
      await request(
        "/api/v1/pages",
        alice,
        "POST",
        command({ projectId: null, parentId: null, title: "Файлы страницы", icon: "page", cover: "none" }),
      )
    ).json(),
  );
  let fileId: string | undefined;
  try {
    const bytes = Buffer.from("Материалы страницы\n"),
      input = command({
        projectId: null,
        pageId: created.id,
        taskId: null,
        filename: "page.txt",
        contentType: "text/plain",
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    const denied = await request("/api/v1/uploads", bob, "POST", input);
    expect(denied.status).toBe(404);
    const ticket = FileUploadTicketSchema.parse(
      await (await request("/api/v1/uploads", alice, "POST", input)).json(),
    );
    fileId = ticket.file.id;
    expect(ticket.file.pageId).toBe(created.id);
    expect(ticket.file.projectId).toBeNull();
    const again = FileUploadTicketSchema.parse(
      await (await request("/api/v1/uploads", alice, "POST", input)).json(),
    );
    expect(again.file.id).toBe(fileId);
    const url = new URL(ticket.parts[0]!.url),
      endpoint = new URL(process.env.S3_ENDPOINT ?? "http://minio:9000");
    const { request: putRequest } = await import("node:http");
    const put = await new Promise<{ status: number; etag: string }>((resolve, reject) => {
      const r = putRequest(
        {
          hostname: endpoint.hostname,
          port: endpoint.port,
          path: url.pathname + url.search,
          method: "PUT",
          headers: { Host: url.host, "Content-Length": bytes.length },
        },
        (result) => {
          result.resume();
          result.on("end", () =>
            resolve({ status: result.statusCode ?? 0, etag: String(result.headers.etag ?? "") }),
          );
        },
      );
      r.on("error", reject);
      r.end(bytes);
    });
    expect(put.status).toBe(200);
    expect((await request(`/api/v1/uploads/${fileId}/content`, alice)).status).toBe(409);
    expect(
      (
        await request(
          `/api/v1/uploads/${fileId}/complete`,
          alice,
          "POST",
          command({ parts: [{ partNumber: 1, etag: put.etag }] }, ticket.file.version),
        )
      ).status,
    ).toBe(201);
    await waitFor(
      async () =>
        FileRecordSchema.parse(await (await request(`/api/v1/uploads/${fileId}`, alice)).json()).state ===
        "available",
      20000,
    );
    expect(
      Buffer.from(await (await request(`/api/v1/uploads/${fileId}/content`, alice)).arrayBuffer()),
    ).toEqual(bytes);
    expect((await request(`/api/v1/uploads/${fileId}`, bob)).status).toBe(404);
    expect((await request(`/api/v1/uploads?pageId=${created.id}`, bob)).status).toBe(404);
    const before = (await pool.query("SELECT object_key FROM uploads WHERE id=$1", [fileId])).rows[0]
      .object_key;
    const move = (projectId: string | null, version: number) =>
      request(
        `/api/v1/pages/${created.id}/commands`,
        alice,
        "POST",
        command({ action: "move", projectId, parentId: null, beforeId: null }, version),
      );
    expect((await move(p.projectId, created.version)).status).toBe(201);
    expect((await request(`/api/v1/uploads/${fileId}/content`, bob)).status).toBe(200);
    expect(
      FilePageSchema.parse(
        await (await request(`/api/v1/uploads?pageId=${created.id}`, bob)).json(),
      ).files.map((f) => f.id),
    ).toContain(fileId);
    expect(
      (await pool.query("SELECT object_key FROM uploads WHERE id=$1", [fileId])).rows[0].object_key,
    ).toBe(before);
    expect((await move(null, created.version + 1)).status).toBe(201);
    expect((await request(`/api/v1/uploads/${fileId}/content`, bob)).status).toBe(404);
  } finally {
    if (fileId) {
      const row = (await pool.query("SELECT object_key,upload_id FROM uploads WHERE id=$1", [fileId]))
        .rows[0];
      if (row?.upload_id) await store.abort(row.object_key, row.upload_id);
      if (row) await store.remove(row.object_key);
      await pool.query("DELETE FROM upload_operations WHERE upload_id=$1", [fileId]);
      await pool.query("DELETE FROM uploads WHERE id=$1", [fileId]);
    }
    await pool.query("DELETE FROM personal_items WHERE target_id=$1", [created.id]);
    await pool.query("DELETE FROM document_updates WHERE document_id=$1", [created.id]);
    await pool.query("DELETE FROM pages WHERE id=$1", [created.id]);
    await dropScratchProject(p.projectId);
  }
});
