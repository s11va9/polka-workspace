import { it, expect, afterAll } from "vitest";
import {
  S3Client,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListMultipartUploadsCommand,
  AbortMultipartUploadCommand,
} from "@aws-sdk/client-s3";
import { createHash, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { pool } from "@polka/db";
import { token, request, FIXTURES } from "../helpers.js";
const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT ?? "http://minio:9000",
  region: "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY ?? "",
    secretAccessKey: process.env.S3_SECRET_KEY ?? "",
  },
});
const Bucket = process.env.S3_BUCKET ?? "polka-files";
afterAll(() => pool.end());
it("uses two real presigned parts, reconciles SQL failure and denies unscanned/anonymous download", async () => {
  const jwt = await token();
  const size = 5 * 1024 * 1024 + 4096;
  const bytes = Buffer.concat([Buffer.alloc(5 * 1024 * 1024, 1), Buffer.alloc(4096, 2)]);
  const start = await request("/api/v1/uploads", jwt, "POST", {
    commandId: randomUUID(),
    payload: {
      projectId: FIXTURES.project,
      taskId: null,
      filename: "probe.txt",
      contentType: "application/octet-stream",
      sha256: createHash("sha256").update(bytes).digest("hex"),
      size,
    },
  });
  expect(start.status).toBe(201);
  const upload = (await start.json()) as {
    file: { id: string; version: number };
    parts: { partNumber: number; url: string }[];
  };
  expect(upload.parts).toHaveLength(2);
  const parts = [];
  const Key = "pending/" + FIXTURES.project + "/" + upload.file.id;
  try {
    for (const part of upload.parts) {
      const url = new URL(part.url);
      const endpoint = new URL(process.env.S3_ENDPOINT ?? "http://minio:9000");
      const response = await new Promise<{ status: number; etag: string }>((resolve, reject) => {
        const req = httpRequest(
          {
            hostname: endpoint.hostname,
            port: endpoint.port,
            path: url.pathname + url.search,
            method: "PUT",
            headers: { Host: url.host, "Content-Length": part.partNumber === 1 ? 5 * 1024 * 1024 : 4096 },
          },
          (r) => {
            r.resume();
            r.on("end", () => resolve({ status: r.statusCode ?? 0, etag: String(r.headers.etag ?? "") }));
          },
        );
        req.on("error", reject);
        req.end(new Uint8Array(part.partNumber === 1 ? 5 * 1024 * 1024 : 4096).fill(part.partNumber));
      });
      expect(response.status).toBe(200);
      parts.push({ partNumber: part.partNumber, etag: response.etag });
    }
    const complete = { commandId: randomUUID(), expectedVersion: upload.file.version, payload: { parts } };
    // Simulate SQL failure after the external multipart object has committed.
    await pool.query(
      `CREATE FUNCTION polka_test_reject_upload() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${upload.file.id}'::uuid AND NEW.state = 'pending_scan' THEN RAISE EXCEPTION 'test upload fault'; END IF; RETURN NEW; END $$; CREATE TRIGGER polka_test_upload BEFORE UPDATE ON uploads FOR EACH ROW EXECUTE FUNCTION polka_test_reject_upload();`,
    );
    try {
      expect(
        (await request("/api/v1/uploads/" + upload.file.id + "/complete", jwt, "POST", complete)).status,
      ).toBe(500);
    } finally {
      await pool.query("DROP TRIGGER polka_test_upload ON uploads; DROP FUNCTION polka_test_reject_upload()");
    }
    const completed = await request("/api/v1/uploads/" + upload.file.id + "/complete", jwt, "POST", complete);
    expect(completed.status).toBe(201);
    expect(((await completed.json()) as { state: string }).state).toBe("pending_scan");
    expect(
      (await request("/api/v1/uploads/" + upload.file.id + "/complete", jwt, "POST", complete)).status,
    ).toBe(201);
    expect((await request("/api/v1/uploads/" + upload.file.id + "/content", jwt)).status).toBe(409);
    expect((await s3.send(new HeadObjectCommand({ Bucket, Key }))).ContentLength).toBe(size);
    const bytes = await (await s3.send(new GetObjectCommand({ Bucket, Key }))).Body!.transformToByteArray();
    expect(bytes[0]).toBe(1);
    expect(bytes.at(-1)).toBe(2);
    expect(
      (await fetch((process.env.S3_ENDPOINT ?? "http://minio:9000") + "/" + Bucket + "/" + Key)).status,
    ).toBe(403);
    expect(
      (await request("/api/v1/uploads/" + upload.file.id + "/complete", await token("eve"), "POST", complete))
        .status,
    ).toBe(404);
  } finally {
    await s3.send(new DeleteObjectCommand({ Bucket, Key }));
    const open = await s3.send(new ListMultipartUploadsCommand({ Bucket, Prefix: Key }));
    for (const u of open.Uploads ?? [])
      if (u.UploadId) await s3.send(new AbortMultipartUploadCommand({ Bucket, Key, UploadId: u.UploadId }));
    await pool.query("DELETE FROM upload_operations WHERE upload_id=$1", [upload.file.id]);
    await pool.query("DELETE FROM uploads WHERE id=$1", [upload.file.id]);
  }
});
