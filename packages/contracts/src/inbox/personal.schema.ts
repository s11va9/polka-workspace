import { z } from "zod";
import { Id } from "../common.ts";
import { TaskQueryPageSchema } from "../views/query.schema.ts";
export const MyWorkPageSchema = TaskQueryPageSchema.extend({
  columnNames: z.record(Id, z.string()).optional(),
});
export const MyWorkRequestSchema = z.strictObject({
  mode: z.enum(["assigned", "created", "following", "today", "overdue", "all"]),
  today: z.iso.date(),
  includeDone: z.boolean().optional(),
  cursor: z.string().max(3000).optional(),
});
export const PersonalItemSchema = z.strictObject({
  id: Id,
  projectId: Id.nullable(),
  kind: z.enum(["project", "task", "page"]),
  title: z.string(),
  key: z.string().optional(),
  favorite: z.boolean(),
  recentAt: z.iso.datetime().nullable(),
});
export const PersonalStateSchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({
    kind: z.enum(["project", "task", "page"]),
    id: Id,
    action: z.enum(["favorite", "unfavorite", "recent"]),
  }),
});
export const PersonalStateResultSchema = z.strictObject({ id: Id, ok: z.literal(true) });
export type MyWorkRequest = z.infer<typeof MyWorkRequestSchema>;
export type PersonalState = z.infer<typeof PersonalStateSchema>;
