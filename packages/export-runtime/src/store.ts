import { createReadStream } from "node:fs";
import {
  S3Client,
  HeadBucketCommand,
  CreateBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
// Reuses the private deployment bucket/credentials. Dedicated prefix is never issued as a signed URL.
export function exportStore(env: NodeJS.ProcessEnv) {
  const Bucket = env.S3_BUCKET ?? "polka-files";
  const s3 = new S3Client({
    region: "us-east-1",
    endpoint: env.S3_ENDPOINT ?? "http://minio:9000",
    forcePathStyle: true,
    credentials: { accessKeyId: env.S3_ACCESS_KEY ?? "", secretAccessKey: env.S3_SECRET_KEY ?? "" },
    maxAttempts: 2,
    requestChecksumCalculation: "WHEN_REQUIRED",
    requestHandler: { connectionTimeout: 5000, requestTimeout: 60000 },
  });
  async function initialize() {
    try {
      await s3.send(new HeadBucketCommand({ Bucket }));
    } catch (e) {
      if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 404) throw e;
      try {
        await s3.send(new CreateBucketCommand({ Bucket }));
      } catch (race) {
        if ((race as { name?: string }).name !== "BucketAlreadyOwnedByYou") throw race;
      }
    }
  }
  return {
    async put(Key: string, path: string, size: number, type: string) {
      await initialize();
      await s3.send(
        new PutObjectCommand({
          Bucket,
          Key,
          Body: createReadStream(path),
          ContentLength: size,
          ContentType: type,
        }),
      );
    },
    async get(Key: string) {
      const result = await s3.send(new GetObjectCommand({ Bucket, Key }));
      if (!result.Body) throw new Error("export_body_missing");
      return result.Body;
    },
    async remove(Key: string) {
      await s3.send(new DeleteObjectCommand({ Bucket, Key }));
    },
    close() {
      s3.destroy();
    },
  };
}
export type ExportStore = ReturnType<typeof exportStore>;
