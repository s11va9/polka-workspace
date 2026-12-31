import { createHash, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { afterAll, expect, it } from "vitest";
import {
  AbortMultipartUploadCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { pool, transaction } from "@polka/db";
import { FIXTURES, request, token } from "../helpers.js";

const endpoint = process.env.S3_ENDPOINT ?? "http://minio:9000";
const Bucket = process.env.S3_BUCKET ?? "polka-files";
const s3 = new S3Client({
  endpoint,
  region: "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY ?? "",
    secretAccessKey: process.env.S3_SECRET_KEY ?? "",
  },
});
afterAll(async () => {
  s3.destroy();
  await pool.end();
});

async function uploadPart(urlString: string, size: number) {
  const url = new URL(urlString);
  const target = new URL(endpoint);
  return new Promise<string>((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: target.hostname,
        port: target.port,
        path: url.pathname + url.search,
        method: "PUT",
        headers: { Host: url.host, "Content-Length": size },
      },
      (response) => {
        response.resume();
        response.on("end", () => {
          if (response.statusCode !== 200) reject(new Error(`Part PUT failed: ${response.statusCode}`));
          else resolve(String(response.headers.etag));
        });
      },
    );
    req.on("error", reject);
    req.end(new Uint8Array(size).fill(7));
  });
}

async function temporaryUpload(
  run: (context: {
    jwt: string;
    id: string;
    Key: string;
    uploadId: string;
    version: number;
    parts: { partNumber: number; etag: string }[];
  }) => Promise<void>,
  actualSize: number,
) {
  const projectId = randomUUID();
  const jwt = await token();
  let id: string | undefined;
  let uploadId: string | undefined;
  let Key: string | undefined;
  await transaction(async (client) => {
    await client.query("INSERT INTO projects(id,organization_id,name) VALUES($1,$2,$3)", [
      projectId,
      FIXTURES.organization,
      "Isolated upload regression " + projectId,
    ]);
    await client.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'member')", [
      projectId,
      FIXTURES.alice,
    ]);
  });
  try {
    const start = await request("/api/v1/uploads", jwt, "POST", {
      commandId: randomUUID(),
      payload: {
        projectId,
        taskId: null,
        filename: "mismatch.txt",
        contentType: "text/plain",
        size: 1024,
        sha256: createHash("sha256").update(Buffer.alloc(1024, 7)).digest("hex"),
      },
    });
    expect(start.status).toBe(201);
    const upload = (await start.json()) as {
      file: { id: string; version: number };
      parts: { partNumber: number; url: string }[];
    };
    id = upload.file.id;
    Key = `pending/${projectId}/${id}`;
    const record = await pool.query<{ upload_id: string }>("SELECT upload_id FROM uploads WHERE id=$1", [id]);
    uploadId = record.rows[0]!.upload_id;
    const part = upload.parts[0]!;
    let etag = await uploadPart(part.url, 1024);
    // Trusted storage fixture deliberately bypasses signed Content-Length to test SQL/S3 size defense.
    if (actualSize !== 1024)
      etag = (
        await s3.send(
          new UploadPartCommand({
            Bucket,
            Key,
            UploadId: uploadId,
            PartNumber: 1,
            Body: Buffer.alloc(actualSize, 7),
          }),
        )
      ).ETag!;
    await run({
      jwt,
      id,
      Key,
      uploadId,
      version: upload.file.version,
      parts: [{ partNumber: part.partNumber, etag }],
    });
  } finally {
    if (Key) {
      await s3.send(new DeleteObjectCommand({ Bucket, Key }));
      if (uploadId) {
        try {
          await s3.send(new AbortMultipartUploadCommand({ Bucket, Key, UploadId: uploadId }));
        } catch (error) {
          if (!(error instanceof Error) || error.name !== "NoSuchUpload") throw error;
        }
      }
    }
    if (id) {
      await pool.query("DELETE FROM upload_operations WHERE upload_id=$1", [id]);
      await pool.query("DELETE FROM uploads WHERE id=$1", [id]);
    }
    await pool.query("DELETE FROM project_members WHERE project_id=$1", [projectId]);
    await pool.query("DELETE FROM projects WHERE id=$1", [projectId]);
  }
}

it("commits aborted after a size mismatch, deletes the object and returns the same validation error on exact retry", async () => {
  await temporaryUpload(async ({ jwt, id, Key, parts, version }) => {
    const intent = { commandId: randomUUID(), expectedVersion: version, payload: { parts } };
    const complete = await request(`/api/v1/uploads/${id}/complete`, jwt, "POST", intent);
    expect(complete.status).toBe(400);
    expect(await complete.json()).toMatchObject({ code: "validation_error" });
    const record = await pool.query<{ state: string }>("SELECT state FROM uploads WHERE id=$1", [id]);
    expect(record.rows[0]?.state).toBe("aborted");
    await expect(s3.send(new HeadObjectCommand({ Bucket, Key }))).rejects.toMatchObject({
      $metadata: { httpStatusCode: 404 },
    });
    const retry = await request(`/api/v1/uploads/${id}/complete`, jwt, "POST", intent);
    expect(retry.status).toBe(400);
    expect(await retry.json()).toMatchObject({ code: "validation_error" });
  }, 2048);
});

it("treats NoSuchUpload as a committed aborted state instead of an internal server error", async () => {
  await temporaryUpload(async ({ jwt, id, Key, uploadId, parts, version }) => {
    const intent = { commandId: randomUUID(), expectedVersion: version, payload: { parts } };
    await s3.send(new AbortMultipartUploadCommand({ Bucket, Key, UploadId: uploadId }));
    const complete = await request(`/api/v1/uploads/${id}/complete`, jwt, "POST", intent);
    expect(complete.status).toBe(409);
    expect(await complete.json()).toMatchObject({ code: "conflict" });
    const record = await pool.query<{ state: string }>("SELECT state FROM uploads WHERE id=$1", [id]);
    expect(record.rows[0]?.state).toBe("aborted");
    expect((await request(`/api/v1/uploads/${id}/complete`, jwt, "POST", intent)).status).toBe(409);
  }, 1024);
});
