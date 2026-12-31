import { z } from "zod";
import { TaskStatus } from "./task.schema.ts";
import { Id, Version } from "../common.ts";
export const LinkKind = z.enum(["related", "blocks", "page"]);
export const LinkedTargetSchema = z.strictObject({
  id: Id,
  projectId: Id.nullable(),
  title: z.string(),
  key: z.string().optional(),
  type: z.enum(["task", "page"]),
});
export const TaskLinksSchema = z.strictObject({
  taskId: Id,
  version: Version,
  links: z
    .array(
      z.strictObject({
        id: Id,
        kind: LinkKind,
        direction: z.enum(["outgoing", "incoming"]),
        target: LinkedTargetSchema.extend({ status: TaskStatus.optional() }).nullable(),
      }),
    )
    .max(200),
});
export const LinkCommandSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("add"), kind: LinkKind, targetId: Id }),
    z.strictObject({ action: z.literal("remove"), linkId: Id }),
  ]),
});
export const LinkResultSchema = z.strictObject({ taskId: Id, version: Version });
export type TaskLinks = z.infer<typeof TaskLinksSchema>;
export type LinkCommand = z.infer<typeof LinkCommandSchema>;
export type LinkedTarget = z.infer<typeof LinkedTargetSchema>;
