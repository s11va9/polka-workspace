import { z } from "zod";
import { Id, Version, Label } from "../common.ts";
export const FileStateSchema = z.enum([
  "preparing",
  "pending",
  "completing",
  "pending_scan",
  "scanning",
  "available",
  "quarantined",
  "aborting",
  "aborted",
  "deleting",
  "deleted",
]);
export const FileContentTypeSchema = z.enum([
  "text/plain",
  "image/png",
  "image/jpeg",
  "application/pdf",
  "application/octet-stream",
]);
export const FileRecordSchema = z.strictObject({
  id: Id,
  projectId: Id.nullable(),
  pageId: Id.nullable().default(null),
  taskId: Id.nullable(),
  uploadedBy: Id,
  filename: z.string().max(200),
  contentType: FileContentTypeSchema,
  size: z
    .number()
    .int()
    .positive()
    .max(20 * 1024 * 1024),
  state: FileStateSchema,
  version: Version,
  createdAt: z.iso.datetime(),
  rejection: z.enum(["size", "checksum", "content_type", "malware", "legacy_unverifiable"]).nullable(),
});
export const FileUploadIntentSchema = z.strictObject({
  commandId: Id,
  payload: z
    .strictObject({
      projectId: Id.nullable(),
      pageId: Id.optional(),
      taskId: Id.nullable(),
      filename: Label(200).refine((s) => !/[\\/]/u.test(s), "Укажите имя файла без пути"),
      contentType: FileContentTypeSchema,
      size: z
        .number()
        .int()
        .positive()
        .max(20 * 1024 * 1024),
      sha256: z.string().regex(/^[0-9a-f]{64}$/u),
    })
    .refine(
      (p) => (p.pageId ? p.projectId === null && p.taskId === null : p.projectId !== null),
      "Выберите проект/задачу или страницу",
    ),
});
export const FileCompleteIntentSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z.strictObject({
    parts: z
      .array(
        z.strictObject({
          partNumber: z.number().int().min(1).max(4),
          etag: z.string().min(1).max(200),
        }),
      )
      .min(1)
      .max(4),
  }),
});
export const FileMutationIntentSchema = z.strictObject({ commandId: Id, expectedVersion: Version });
export const FileUploadTicketSchema = z.strictObject({
  file: FileRecordSchema,
  partSize: z.number().int().positive(),
  expiresAt: z.iso.datetime(),
  parts: z.array(z.strictObject({ partNumber: z.number().int().min(1).max(4), url: z.url() })).max(4),
});
export type FileRecord = z.infer<typeof FileRecordSchema>;
export type FileUploadIntent = z.infer<typeof FileUploadIntentSchema>;
export type FileCompleteIntent = z.infer<typeof FileCompleteIntentSchema>;
export type FileMutationIntent = z.infer<typeof FileMutationIntentSchema>;

export const FilePageSchema = z.strictObject({
  files: z.array(FileRecordSchema).max(50),
  nextCursor: Id.nullable(),
});
