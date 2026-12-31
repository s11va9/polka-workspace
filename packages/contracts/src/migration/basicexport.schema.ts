import { z } from "zod";
import { Id, LanguageSchema, Version } from "../common.ts";
export const ExportTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("project"), id: Id, format: z.enum(["csv", "json"]) }),
  z.strictObject({ kind: z.literal("database"), id: Id, format: z.enum(["csv", "json"]) }),
  z.strictObject({ kind: z.literal("page"), id: Id, format: z.literal("markdown") }),
]);
// Language belongs to the job, not its source. Switching language must not hide
// previous exports, change their target checks, or regenerate existing artifacts.
export const ExportCreateSchema = z.strictObject({
  commandId: Id,
  payload: ExportTargetSchema,
  language: LanguageSchema.optional(),
});
export const ExportCancelSchema = z.strictObject({ commandId: Id, expectedVersion: Version });
export const ExportRunSchema = z.strictObject({
  id: Id,
  version: Version,
  target: ExportTargetSchema,
  language: LanguageSchema.default("ru"),
  state: z.enum(["queued", "running", "ready", "failed", "cancelled", "expired"]),
  processed: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  error: z.enum(["access_changed", "limit_exceeded", "processing_failed"]).nullable(),
  warnings: z.array(z.string().max(200)).max(20),
});
export const ExportListSchema = z.array(ExportRunSchema).max(20);
export type ExportTarget = z.infer<typeof ExportTargetSchema>;
export type ExportCreate = z.infer<typeof ExportCreateSchema>;
export type ExportRun = z.infer<typeof ExportRunSchema>;
export type ExportCancel = z.infer<typeof ExportCancelSchema>;
