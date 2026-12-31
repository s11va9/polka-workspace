import {
  S3Client,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  HeadObjectCommand,
  AbortMultipartUploadCommand,
  CreateBucketCommand,
  HeadBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListMultipartUploadsCommand,
  CopyObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { MAX_FILE_BYTES, PART_BYTES, type FileContentType } from "../domain/policy.js";
export type Part = { partNumber: number; etag: string };
export interface StoragePort {
  close(): void;
  copy(sourceKey: string, destinationKey: string): Promise<void>;
  create(key: string, type: FileContentType): Promise<string>;
  ticket(key: string, uploadId: string, size: number): Promise<{ partNumber: number; url: string }[]>;
  head(key: string): Promise<{ size: number; etag: string } | null>;
  complete(key: string, uploadId: string, parts: Part[]): Promise<{ size: number; etag: string } | null>;
  abort(key: string, uploadId: string): Promise<void>;
  remove(key: string): Promise<void>;
  bytes(key: string): Promise<Uint8Array>;
  orphanUploads(before: Date, key: string): Promise<{ key: string; uploadId: string }[]>;
}
const missing = (error: unknown) =>
  (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 404;
const absentUpload = (error: unknown) => (error as { name?: string })?.name === "NoSuchUpload";
// This adapter never signs GET. Downloads use the application's authenticated ACL gateway.
export function createS3Storage(env: NodeJS.ProcessEnv): StoragePort {
  const Bucket = env.S3_BUCKET ?? "polka-files";
  const options = {
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: env.S3_ACCESS_KEY ?? "", secretAccessKey: env.S3_SECRET_KEY ?? "" },
    requestChecksumCalculation: "WHEN_REQUIRED" as const,
    maxAttempts: 2,
  };
  const s3 = new S3Client({
    ...options,
    endpoint: env.S3_ENDPOINT ?? "http://minio:9000",
    requestHandler: { connectionTimeout: 5000, requestTimeout: 15000 },
  });
  const signer = new S3Client({ ...options, endpoint: env.S3_PUBLIC_ENDPOINT ?? "http://localhost:8333" });
  let initialization: Promise<void> | undefined;
  async function initialize() {
    initialization ??= (async () => {
      try {
        await s3.send(new HeadBucketCommand({ Bucket }));
      } catch (error) {
        if (!missing(error)) throw error;
        try {
          await s3.send(new CreateBucketCommand({ Bucket }));
        } catch (race) {
          if ((race as { name?: string })?.name !== "BucketAlreadyOwnedByYou") throw race;
        }
      }
    })().catch((error) => {
      initialization = undefined;
      throw error;
    });
    await initialization;
  }
  const head: StoragePort["head"] = async (Key) => {
    try {
      const result = await s3.send(new HeadObjectCommand({ Bucket, Key }));
      if (result.ContentLength === undefined || !result.ETag) throw new Error("file_object_metadata_missing");
      return { size: result.ContentLength, etag: result.ETag };
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  };

  return {
    close() {
      s3.destroy();
      signer.destroy();
    },
    async copy(sourceKey, Key) {
      await s3.send(
        new CopyObjectCommand({
          Bucket,
          Key,
          CopySource: encodeURIComponent(Bucket + "/" + sourceKey),
          MetadataDirective: "COPY",
        }),
      );
    },
    async create(Key, ContentType) {
      await initialize();
      const result = await s3.send(new CreateMultipartUploadCommand({ Bucket, Key, ContentType }));
      if (!result.UploadId) throw new Error("file_multipart_id_missing");
      return result.UploadId;
    },
    async ticket(Key, UploadId, size) {
      if (size <= 0 || size > MAX_FILE_BYTES) throw new Error("file_size_invalid");
      return Promise.all(
        Array.from({ length: Math.ceil(size / PART_BYTES) }, async (_, i) => ({
          partNumber: i + 1,
          url: await getSignedUrl(
            signer,
            new UploadPartCommand({
              Bucket,
              Key,
              UploadId,
              PartNumber: i + 1,
              ContentLength: Math.min(PART_BYTES, size - i * PART_BYTES),
            }),
            { expiresIn: 300, signableHeaders: new Set(["content-length"]) },
          ),
        })),
      );
    },
    head,
    async complete(Key, UploadId, parts) {
      const existing = await head(Key);
      if (existing) return existing;
      try {
        await s3.send(
          new CompleteMultipartUploadCommand({
            Bucket,
            Key,
            UploadId,
            MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
          }),
        );
      } catch (error) {
        if (!absentUpload(error)) throw error;
      }
      return head(Key); // Reconcile completion by a concurrent caller, including NoSuchUpload.
    },
    async abort(Key, UploadId) {
      try {
        await s3.send(new AbortMultipartUploadCommand({ Bucket, Key, UploadId }));
      } catch (error) {
        if (!absentUpload(error) && !missing(error)) throw error;
      }
    },
    async remove(Key) {
      await s3.send(new DeleteObjectCommand({ Bucket, Key }));
    },
    async bytes(Key) {
      const result = await s3.send(new GetObjectCommand({ Bucket, Key }));
      const body = result.Body;
      if (!body || result.ContentLength === undefined || result.ContentLength > MAX_FILE_BYTES) {
        if (body && "destroy" in body) body.destroy();
        throw new Error("file_read_size_invalid");
      }
      if (!(Symbol.asyncIterator in body) || !("destroy" in body))
        throw new Error("file_read_stream_invalid");
      const chunks: Uint8Array[] = [];
      let total = 0;
      for await (const chunk of body as AsyncIterable<Uint8Array>) {
        total += chunk.length;
        if (total > MAX_FILE_BYTES) {
          body.destroy();
          throw new Error("file_read_size_invalid");
        }
        chunks.push(chunk);
      }
      if (total !== result.ContentLength) throw new Error("file_read_incomplete");
      return Buffer.concat(chunks, total);
    },
    async orphanUploads(before, key) {
      const out: { key: string; uploadId: string }[] = [];
      let KeyMarker: string | undefined,
        UploadIdMarker: string | undefined,
        pages = 0;
      do {
        const page = await s3.send(
          new ListMultipartUploadsCommand({
            Bucket,
            Prefix: key,
            MaxUploads: 100,
            ...(KeyMarker ? { KeyMarker } : {}),
            ...(UploadIdMarker ? { UploadIdMarker } : {}),
          }),
        );
        for (const upload of page.Uploads ?? [])
          if (upload.Key === key && upload.UploadId && upload.Initiated && upload.Initiated < before)
            out.push({ key: upload.Key, uploadId: upload.UploadId });
        KeyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
        UploadIdMarker = page.IsTruncated ? page.NextUploadIdMarker : undefined;
        // Bound a worker pass, resume from the next key on the next scheduled pass.
        pages++;
      } while (KeyMarker && out.length < 100 && pages < 5);
      if (KeyMarker) throw new Error("file_multipart_listing_limit");
      return out;
    },
  };
}
