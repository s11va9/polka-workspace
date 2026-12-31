import { z } from "zod";
import { Id, Version } from "../common.ts";
import { ContentSequence } from "./docversions.schema.ts";
const RelativePosition = z
  .string()
  .min(4)
  .max(344)
  .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u);
const CommentBody = z
  .string()
  .trim()
  .min(1)
  .max(10000)
  .regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/u);
export const DocumentCommentMessageSchema = z.strictObject({
  id: Id,
  threadId: Id,
  authorId: Id,
  authorName: z.string(),
  body: CommentBody.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable(),
});
export const DocumentCommentThreadSchema = z.strictObject({
  id: Id,
  pageId: Id,
  createdBy: Id,
  version: Version,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
  resolvedBy: Id.nullable(),
  anchorSeq: ContentSequence,
  anchor: z
    .strictObject({
      state: z.literal("anchored"),
      schemaVersion: z.literal("2"),
      start: RelativePosition,
      end: RelativePosition,
    })
    .or(z.strictObject({ state: z.literal("orphaned") })),
  firstMessage: DocumentCommentMessageSchema,
  canResolve: z.boolean(),
  canDelete: z.boolean(),
});
export const DocumentCommentQuerySchema = z.strictObject({ cursor: Id.optional() });
export const DocumentCommentListSchema = z.strictObject({
  threads: z.array(DocumentCommentThreadSchema).max(50),
  nextCursor: Id.nullable(),
  contentSeq: ContentSequence,
  canComment: z.boolean(),
});
export const DocumentCommentDetailSchema = z.strictObject({
  thread: DocumentCommentThreadSchema,
  messages: z.array(DocumentCommentMessageSchema).max(50),
  nextCursor: Id.nullable(),
  canComment: z.boolean(),
});
export const DocumentCommentCommandSchema = z.strictObject({
  commandId: Id,
  payload: z.discriminatedUnion("action", [
    z.strictObject({
      action: z.literal("create"),
      body: CommentBody,
      expectedContentSeq: ContentSequence,
      start: RelativePosition,
      end: RelativePosition,
    }),
    z.strictObject({ action: z.literal("reply"), threadId: Id, expectedVersion: Version, body: CommentBody }),
    z.strictObject({
      action: z.literal("edit"),
      threadId: Id,
      messageId: Id,
      expectedVersion: Version,
      body: CommentBody,
    }),
    z.strictObject({
      action: z.literal("delete_message"),
      threadId: Id,
      messageId: Id,
      expectedVersion: Version,
    }),
    z.strictObject({
      action: z.literal("resolve"),
      threadId: Id,
      expectedVersion: Version,
      resolved: z.boolean(),
    }),
    z.strictObject({ action: z.literal("delete_thread"), threadId: Id, expectedVersion: Version }),
  ]),
});
export const DocumentCommentResultSchema = z.strictObject({
  id: Id,
  pageId: Id,
  version: Version,
  messageId: Id.nullable(),
});
export type DocumentCommentCommand = z.infer<typeof DocumentCommentCommandSchema>;
export type DocumentCommentQuery = z.infer<typeof DocumentCommentQuerySchema>;
