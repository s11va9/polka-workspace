import { NumberTotalSchema } from "../tasks/systemstickers.schema.ts";
import { z } from "zod";
import { Id, Version, Label } from "../common.ts";
import { TaskSchema, UpdateTaskSchema } from "../tasks/task.schema.ts";
import { TaskFieldValueSchema } from "../tasks/fields.schema.ts";
// Bounded AST: all predicates AND an optional any group. SQL identifiers never come from a client.
export const QueryPredicateSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("sprint"),
    fieldId: Id,
    timeZone: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z0-9_+\/-]+$/),
  }),
  z.strictObject({
    kind: z.literal("text"),
    field: z.enum(["title", "key", "titleOrKey"]),
    op: z.enum(["contains", "eq"]),
    value: Label(200),
  }),
  z.strictObject({
    kind: z.literal("choice"),
    field: z.enum([
      "status",
      "priority",
      "type",
      "columnId",
      "parentId",
      "createdBy",
      "assigneeId",
      "followerId",
    ]),
    op: z.enum(["in", "notIn", "empty"]),
    values: z.array(z.string().max(64)).max(20),
  }),
  z.strictObject({
    kind: z.literal("date"),
    field: z.enum(["dueDate", "calendarStart", "createdAt", "updatedAt"]),
    op: z.enum(["on", "before", "onOrBefore", "after", "empty"]),
    value: z.iso.date().nullable(),
  }),
  z.strictObject({
    kind: z.literal("custom"),
    fieldId: Id,
    op: z.enum(["eq", "contains", "empty"]),
    value: z.union([
      z
        .string()
        .max(1000)
        .regex(/^[^\u0000\p{Cs}]*$/u),
      z.number().finite(),
      z.boolean(),
      z.null(),
    ]),
  }),
]);
export const QuerySpecSchema = z.strictObject({
  all: z.array(QueryPredicateSchema).max(16),
  any: z.array(QueryPredicateSchema).max(16),
  sort: z.union([
    z.strictObject({
      field: z.enum(["title", "dueDate", "priority", "status", "createdAt", "updatedAt", "rank"]),
      direction: z.enum(["asc", "desc"]),
    }),
    z.strictObject({
      field: z.literal("customNumber"),
      fieldId: Id,
      direction: z.enum(["asc", "desc"]),
    }),
  ]),
});
export const QueryRequestSchema = z.strictObject({
  boardId: Id.optional(),
  columnId: Id.optional(),
  includeEstimates: z.boolean().optional(),
  groupByColumn: z.boolean().optional(),
  spec: QuerySpecSchema,
  cursor: z.string().max(3000).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export const QueryTaskSchema = TaskSchema.extend({
  fields: z.array(TaskFieldValueSchema),
  estimateSeconds: z.number().int().nonnegative().nullable().optional(),
});
export const TaskQueryPageSchema = z.strictObject({
  columnStats: z
    .array(
      z.strictObject({
        columnId: Id,
        total: z.number().int().nonnegative(),
        checklistDone: z.number().int().nonnegative(),
        checklistTotal: z.number().int().nonnegative(),
        nextCursor: z.string().nullable(),
      }),
    )
    .optional(),
  tasks: z.array(QueryTaskSchema).max(100),
  total: z.number().int().nonnegative(),
  checklistDone: z.number().int().nonnegative(),
  checklistTotal: z.number().int().nonnegative(),
  nextCursor: z.string().nullable(),
  numberTotals: z.array(NumberTotalSchema).max(1500).optional(),
  revision: z.string(),
});
export const ViewColumnSchema = z.strictObject({
  key: z
    .string()
    .regex(/^(title|status|priority|type|dueDate|assignees|structure|estimate|field:[0-9a-f-]{36})$/),
  width: z.number().int().min(90).max(640),
  hidden: z.boolean(),
});
export const ViewLayoutSchema = z.strictObject({
  mode: z.enum(["table", "list", "board"]),
  columns: z.array(ViewColumnSchema).max(60),
});
export const SavedViewSchema = z.strictObject({
  id: Id,
  projectId: Id,
  ownerId: Id,
  name: z.string(),
  visibility: z.enum(["personal", "shared"]),
  boardId: Id.nullable(),
  spec: QuerySpecSchema,
  layout: ViewLayoutSchema,
  version: Version,
});
export const SaveViewSchema = z
  .strictObject({
    commandId: Id,
    id: Id.optional(),
    expectedVersion: Version.optional(),
    payload: z.discriminatedUnion("action", [
      z.strictObject({
        action: z.literal("save"),
        name: Label(80),
        visibility: z.enum(["personal", "shared"]),
        boardId: Id.nullable(),
        spec: QuerySpecSchema,
        layout: ViewLayoutSchema,
      }),
      z.strictObject({ action: z.literal("delete") }),
    ]),
  })
  .refine(
    (v) => (v.id ? v.expectedVersion !== undefined : v.payload.action === "save"),
    "Для изменения нужна версия",
  );
export const SaveViewResultSchema = z.strictObject({
  id: Id,
  version: Version,
  view: SavedViewSchema.nullable(),
});
export const BulkTasksSchema = z
  .strictObject({
    rows: z
      .array(z.strictObject({ taskId: Id, commandId: Id, expectedVersion: Version }))
      .min(1)
      .max(100),
    payload: UpdateTaskSchema.shape.payload,
  })
  .refine(
    (v) =>
      new Set(v.rows.map((r) => r.taskId)).size === v.rows.length &&
      new Set(v.rows.map((r) => r.commandId)).size === v.rows.length,
    "Повтор строки или команды",
  );
export const BulkTasksResultSchema = z.strictObject({
  results: z
    .array(
      z.strictObject({
        taskId: Id,
        ok: z.boolean(),
        version: Version.optional(),
        code: z.string().optional(),
        message: z.string().optional(),
      }),
    )
    .max(100),
});
export type QuerySpec = z.infer<typeof QuerySpecSchema>;
export type QueryPredicate = z.infer<typeof QueryPredicateSchema>;
export type QueryRequest = z.infer<typeof QueryRequestSchema>;
export type QueryTask = z.infer<typeof QueryTaskSchema>;
export type SavedView = z.infer<typeof SavedViewSchema>;
export type SaveView = z.infer<typeof SaveViewSchema>;
export type ViewLayout = z.infer<typeof ViewLayoutSchema>;
export type BulkTasks = z.infer<typeof BulkTasksSchema>;
