import { z } from "zod";
import { Id, Version } from "../common.ts";
import { TaskPersonSchema } from "../tasks/task.schema.ts";
const Sequence = z.number().int().min(0).max(2147483647);
const Text = z
  .string()
  .trim()
  .min(1)
  .max(8000)
  .refine((s) => !/[\u0000\p{Cs}]/u.test(s), "Недопустимые символы");
const Mentions = z
  .array(Id)
  .max(20)
  .refine((ids) => new Set(ids).size === ids.length, "Участник указан дважды");
export const ChatEmoji = z.enum(["👍", "❤️", "🎉", "🚀", "👀", "✅"]);
export const ChatMessageSchema = z.strictObject({
  id: Id,
  taskId: Id,
  clientMessageId: Id,
  sequence: Sequence,
  version: Version,
  author: TaskPersonSchema,
  text: z.string().max(8000),
  deleted: z.boolean(),
  edited: z.boolean(),
  createdAt: z.iso.datetime(),
  replyTo: Id.nullable(),
  rootId: Id.nullable(),
  mentions: z.array(TaskPersonSchema).max(20),
  replyCount: Sequence,
  reactions: z
    .array(z.strictObject({ emoji: ChatEmoji, count: z.number().int().positive(), mine: z.boolean() }))
    .max(6),
});
export const ChatQuerySchema = z.strictObject({ before: Sequence.optional(), threadId: Id.optional() });
export const ChatPageSchema = z.strictObject({
  messages: z.array(ChatMessageSchema).max(50),
  root: ChatMessageSchema.nullable(),
  lastSequence: Sequence,
  version: Version,
  readSequence: Sequence,
  unreadCount: Sequence,
  nextBefore: Sequence.nullable(),
});
export const ChatCommandSchema = z
  .strictObject({
    commandId: Id,
    expectedVersion: Version.optional(),
    payload: z.discriminatedUnion("action", [
      z.strictObject({
        action: z.literal("send"),
        clientMessageId: Id,
        text: Text,
        mentions: Mentions,
        replyTo: Id.nullable(),
      }),
      z.strictObject({ action: z.literal("edit"), messageId: Id, text: Text, mentions: Mentions }),
      z.strictObject({ action: z.literal("delete"), messageId: Id }),
      z.strictObject({ action: z.literal("react"), messageId: Id, emoji: ChatEmoji, active: z.boolean() }),
      z.strictObject({ action: z.literal("read"), sequence: Sequence }),
    ]),
  })
  .refine(
    (x) => ["send", "read"].includes(x.payload.action) || x.expectedVersion !== undefined,
    "Укажите версию сообщения",
  );
export const ChatResultSchema = z.strictObject({ id: Id, version: Version, sequence: Sequence });
export type ChatCommand = z.infer<typeof ChatCommandSchema>;
export type ChatPage = z.infer<typeof ChatPageSchema>;
export type ChatMessage = z.infer<typeof ChatMessageSchema>;
export type ChatQuery = z.infer<typeof ChatQuerySchema>;
