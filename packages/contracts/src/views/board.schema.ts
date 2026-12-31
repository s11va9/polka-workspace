import { NumberTotalSchema } from "../tasks/systemstickers.schema.ts";
import { z } from "zod";
import { Id, Version, Label, LanguageSchema } from "../common.ts";
import { TaskSchema, TaskStatus } from "../tasks/task.schema.ts";
// Only used at creation time by the project, board and demo initializers.
export const starterBoard = {
  ru: { name: "Основная", columns: ["Идеи", "В работе", "На проверке", "Готово"] },
  en: { name: "Main", columns: ["Ideas", "In progress", "In review", "Done"] },
  "zh-CN": { name: "主看板", columns: ["想法", "进行中", "审核中", "已完成"] },
} as const;
export const BoardTone = z.enum(["purple", "blue", "orange", "sage", "rose", "sand"]);
export const BoardSchema = z.strictObject({
  id: Id,
  projectId: Id,
  name: Label(80),
  position: z.number().int().nonnegative(),
  version: Version,
  archived: z.boolean(),
  taskCount: z.number().int().nonnegative(),
});
export const ColumnSchema = z.strictObject({
  id: Id,
  boardId: Id,
  name: Label(80),
  position: z.number().int().nonnegative(),
  state: TaskStatus,
  tone: BoardTone,
  version: Version,
  archived: z.boolean(),
});
const Stats = z.strictObject({
  total: z.number().int().nonnegative(),
  checklistDone: z.number().int().nonnegative(),
  checklistTotal: z.number().int().nonnegative(),
});
export const BoardPageSchema = z.strictObject({
  tasks: z.array(TaskSchema).max(50),
  nextCursor: Id.nullable(),
  previousCursor: Id.optional(),
});
export const BoardSnapshotSchema = z.strictObject({
  board: BoardSchema,
  columns: z
    .array(
      ColumnSchema.extend({
        stats: Stats,
        numberTotals: z.array(NumberTotalSchema).max(50).optional(),
        tasks: z.array(TaskSchema).max(50),
        nextCursor: Id.nullable(),
        previousCursor: Id.optional(),
      }),
    )
    .max(30),
});
const ids = z
  .array(Id)
  .min(1)
  .max(50)
  .refine((x) => new Set(x).size === x.length, "Повтор ID");
export const BoardCommandSchema = z
  .strictObject({
    commandId: Id,
    expectedVersion: Version.optional(),
    payload: z.discriminatedUnion("action", [
      z.strictObject({
        action: z.literal("createBoard"),
        name: Label(80),
        initialLanguage: LanguageSchema.optional(),
      }),
      z.strictObject({ action: z.literal("renameBoard"), boardId: Id, name: Label(80) }),
      z.strictObject({ action: z.literal("archiveBoard"), boardId: Id }),
      z.strictObject({ action: z.literal("restoreBoard"), boardId: Id }),
      z.strictObject({ action: z.literal("reorderBoards"), boardId: Id, ids }),
      z.strictObject({
        action: z.literal("createColumn"),
        boardId: Id,
        name: Label(80),
        state: TaskStatus,
        tone: BoardTone,
      }),
      z.strictObject({
        action: z.literal("renameColumn"),
        boardId: Id,
        columnId: Id,
        name: Label(80),
        tone: BoardTone,
      }),
      z.strictObject({ action: z.literal("archiveColumn"), boardId: Id, columnId: Id }),
      z.strictObject({ action: z.literal("restoreColumn"), boardId: Id, columnId: Id }),
      z.strictObject({ action: z.literal("reorderColumns"), boardId: Id, ids }),
    ]),
  })
  .refine((x) => x.payload.action === "createBoard" || x.expectedVersion !== undefined, "Нужна версия доски");
export const BoardResultSchema = z.strictObject({ boardId: Id, version: Version });
export const MovePlacementSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  sourceBoardVersion: Version,
  destinationBoardVersion: Version,
  payload: z.strictObject({ sourceColumnId: Id, columnId: Id, beforeId: Id.nullable() }),
});
export const MoveResultSchema = z.strictObject({
  taskId: Id,
  version: Version,
  boardId: Id,
  columnId: Id,
  sourceBoardVersion: Version,
  destinationBoardVersion: Version,
});
export type Board = z.infer<typeof BoardSchema>;
export type BoardColumn = z.infer<typeof ColumnSchema>;
export type BoardSnapshot = z.infer<typeof BoardSnapshotSchema>;
export type BoardCommand = z.infer<typeof BoardCommandSchema>;
export type MovePlacement = z.infer<typeof MovePlacementSchema>;
