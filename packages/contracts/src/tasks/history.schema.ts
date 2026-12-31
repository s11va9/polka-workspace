import { z } from "zod";
import { Id, Version } from "../common.ts";
export const TaskStorageState = z.enum(["active", "archived", "deleted"]);
export const TaskLifecycleCommandSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z.strictObject({ action: z.enum(["archive", "trash", "restore"]) }),
});
export const TaskLifecycleResultSchema = z.strictObject({
  taskId: Id,
  version: Version,
  state: TaskStorageState,
  affected: z.number().int().min(1).max(1000),
});
export const TaskHistoryPageSchema = z.strictObject({
  entries: z
    .array(
      z.strictObject({
        id: Id,
        action: z.string(),
        actor: z.string(),
        at: z.iso.datetime(),
        changes: z.array(
          z.strictObject({ field: z.string(), before: z.string().nullable(), after: z.string().nullable() }),
        ),
      }),
    )
    .max(50),
  nextCursor: Id.nullable(),
});
export type TaskLifecycleCommand = z.infer<typeof TaskLifecycleCommandSchema>;
export type TaskHistoryPage = z.infer<typeof TaskHistoryPageSchema>;
