import { z } from "zod";
import { Id, Version, Label, nonEmpty } from "../common.ts";
import { TaskType, TaskPriority, RichDocumentSchema } from "../tasks/task.schema.ts";
import { FieldDefinitionSchema, FieldValueSchema } from "../tasks/fields.schema.ts";
import { CompletionPolicy, ChecklistDate } from "../tasks/subtasks.schema.ts";
import { BoardTone } from "../views/board.schema.ts";
const Node = z.strictObject({
  id: Id,
  parentId: Id.nullable(),
  boardId: Id,
  columnId: Id,
  title: Label(200),
  description: RichDocumentSchema.nullable(),
  type: TaskType,
  priority: TaskPriority,
  cover: BoardTone.nullable(),
  completionPolicy: CompletionPolicy,
  startDate: ChecklistDate.nullable(),
  dueDate: ChecklistDate.nullable(),
  milestone: z.boolean(),
  values: z.array(z.strictObject({ fieldId: Id, value: FieldValueSchema })).max(50),
  checklist: z.array(z.strictObject({ text: Label(300), dueDate: ChecklistDate.nullable() })).max(200),
});
export const WorkSnapshotSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    kind: z.enum(["task", "project"]),
    tasks: z.array(Node).max(100),
    fields: z.array(FieldDefinitionSchema).max(50),
    boards: z
      .array(
        z.strictObject({
          id: Id,
          name: Label(80),
          columns: z
            .array(
              z.strictObject({
                id: Id,
                name: Label(80),
                state: z.enum(["todo", "doing", "done"]),
                tone: BoardTone,
              }),
            )
            .min(1)
            .max(30),
        }),
      )
      .min(1)
      .max(50),
    links: z
      .array(z.strictObject({ sourceId: Id, targetId: Id, kind: z.enum(["related", "blocks"]) }))
      .max(1000),
    omitted: z.array(z.string()).max(20),
  })
  .refine((v) => BufferlessSize(v) <= 2_000_000, "Структура шаблона больше 2 МБ");
function BufferlessSize(v: unknown) {
  return new TextEncoder().encode(JSON.stringify(v)).byteLength;
}
export const WorkTemplateCardSchema = z.strictObject({
  id: Id,
  revisionId: Id,
  projectId: Id,
  sourceTaskId: Id.nullable(),
  canManage: z.boolean(),
  canUse: z.boolean(),
  kind: z.enum(["task", "project"]),
  name: Label(100),
  version: Version,
  archived: z.boolean(),
  createdAt: z.iso.datetime(),
  taskCount: z.number().int().nonnegative().max(100),
});
export const WorkTemplateSchema = WorkTemplateCardSchema.extend({ snapshot: WorkSnapshotSchema });
export const WorkTemplateListSchema = z.strictObject({
  templates: z.array(WorkTemplateCardSchema).max(50),
  nextCursor: Id.nullable(),
});
export const WorkTemplateSaveSchema = z.strictObject({
  commandId: Id,
  expectedSourceVersion: Version,
  payload: z.strictObject({ name: Label(100), sourceTaskId: Id.optional() }),
});
export const WorkTemplateUpdateSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z
    .strictObject({
      name: Label(100).optional(),
      archived: z.boolean().optional(),
      refresh: z.literal(true).optional(),
    })
    .refine(nonEmpty, "Нет изменений"),
});
export const WorkTemplateApplySchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({
    revisionId: Id,
    projectId: Id.optional(),
    boardId: Id.optional(),
    name: Label(100).optional(),
    dateOffsetDays: z.number().int().min(-3660).max(3660).default(0),
  }),
});
export const WorkTemplateResultSchema = z.strictObject({
  projectId: Id,
  taskIds: z.array(Id).max(100),
  rootTaskIds: z.array(Id).max(100),
});
export type WorkSnapshot = z.infer<typeof WorkSnapshotSchema>;
export type WorkTemplateSave = z.infer<typeof WorkTemplateSaveSchema>;
export type WorkTemplateUpdate = z.infer<typeof WorkTemplateUpdateSchema>;
export type WorkTemplateApply = z.infer<typeof WorkTemplateApplySchema>;
export type WorkTemplate = z.infer<typeof WorkTemplateSchema>;

export type WorkTemplateResult = z.infer<typeof WorkTemplateResultSchema>;
