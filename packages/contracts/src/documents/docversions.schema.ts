import { z } from "zod";
import { Id } from "../common.ts";
export const ContentSequence = z.string().regex(/^(0|[1-9][0-9]{0,18})$/u);
export const DocumentVersionCardSchema = z.strictObject({
  id: Id,
  pageId: Id,
  name: z.string().max(120),
  contentSeq: ContentSequence,
  schemaVersion: z.enum(["1", "2"]),
  createdBy: Id,
  createdAt: z.iso.datetime(),
  reason: z.enum(["manual", "before_restore", "restored"]),
});
export const DocumentVersionListSchema = z.strictObject({
  contentSeq: ContentSequence,
  versions: z.array(DocumentVersionCardSchema).max(50),
  nextCursor: Id.nullable(),
});
export const DocumentVersionSchema = DocumentVersionCardSchema.extend({
  content: z.strictObject({ type: z.literal("doc"), content: z.array(z.unknown()).max(10000) }),
});
export const DocumentVersionQuerySchema = z.strictObject({ cursor: Id.optional() });
export const DocumentVersionCommandSchema = z.strictObject({
  commandId: Id,
  expectedContentSeq: ContentSequence,
  payload: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("snapshot"), name: z.string().trim().min(1).max(120) }),
    z.strictObject({ action: z.literal("restore"), snapshotId: Id }),
  ]),
});
export const DocumentVersionResultSchema = z.strictObject({
  id: Id,
  contentSeq: ContentSequence,
  snapshotId: Id,
});
export type DocumentVersionCommand = z.infer<typeof DocumentVersionCommandSchema>;
export type DocumentVersionQuery = z.infer<typeof DocumentVersionQuerySchema>;
export type DocumentVersionCard = z.infer<typeof DocumentVersionCardSchema>;
