import { test, expect } from "vitest";
import { randomUUID, createHash } from "node:crypto";
import { createS3Storage, inspectBytes } from "../../packages/file-storage/src/index.js";
// Infrastructure adapter only; application ACL/idempotent command coverage belongs to F020 lifecycle.
test("real MinIO adapter reconciles concurrent completion, reads exact bytes, stays private, and aborts idempotently", async () => {
  const endpoint = process.env.S3_ENDPOINT ?? "http://minio:9000";
  const store = createS3Storage({ ...process.env, S3_PUBLIC_ENDPOINT: endpoint });
  const key = "pending/adapter-tests/" + randomUUID(),
    abandoned = "pending/adapter-tests/" + randomUUID();
  const bytes = Buffer.from("Рабочий документ команды\n");
  let id: string | undefined, orphan: string | undefined;
  try {
    id = await store.create(key, "text/plain");
    orphan = await store.create(abandoned, "text/plain");
    const parts = await store.ticket(key, id, bytes.length);
    expect(parts).toHaveLength(1);
    expect(new URL(parts[0]!.url).searchParams.get("X-Amz-SignedHeaders")).toContain("content-length");
    expect(
      (await fetch(parts[0]!.url, { method: "PUT", body: Buffer.concat([bytes, Buffer.from("extra")]) }))
        .status,
    ).toBe(403);
    const response = await fetch(parts[0]!.url, { method: "PUT", body: bytes });
    expect(response.status).toBe(200);
    const etag = response.headers.get("etag");
    expect(etag).toBeTruthy();
    const complete = [{ partNumber: 1, etag: etag! }];
    const [first, second] = await Promise.all([
      store.complete(key, id, complete),
      store.complete(key, id, complete),
    ]);
    expect(first?.size).toBe(bytes.length);
    expect(second).toEqual(first);
    expect(await store.complete(key, id, complete)).toEqual(first);
    const actual = await store.bytes(key);
    expect(Buffer.from(actual)).toEqual(bytes);
    expect(
      inspectBytes(actual, "text/plain", bytes.length, createHash("sha256").update(bytes).digest("hex")),
    ).toBeNull();
    expect((await fetch(endpoint + "/" + (process.env.S3_BUCKET ?? "polka-files") + "/" + key)).status).toBe(
      403,
    );
    await store.abort(abandoned, orphan);
    await store.abort(abandoned, orphan);
    expect(await store.complete(abandoned, orphan, complete)).toBeNull();
  } finally {
    await store.remove(key);
    await store.remove(abandoned);
    if (id) await store.abort(key, id);
    if (orphan) await store.abort(abandoned, orphan);
    store.close();
  }
});
