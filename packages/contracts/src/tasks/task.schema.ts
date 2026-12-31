import { TaskClockSchema } from "./systemstickers.schema.ts";
import { z } from "zod";
import { Id, Version, Label, nonEmpty } from "../common.ts";
import { CompletionPolicy, TaskProgressSchema } from "./subtasks.schema.ts";
import { TaskFieldValueSchema, TaskFieldsInput } from "./fields.schema.ts";
// F-009: the task card. A task has a UUID and a key (<prefix>-<number>) that never changes, one owning
// project, title, rich description, type, priority, due date, assignees, followers and a version.
export const TaskStatus = z.enum(["todo", "doing", "done"]);
export const TaskType = z.enum(["task", "bug", "feature"]);
export const TaskPriority = z.enum(["none", "low", "medium", "high"]);
export const TaskKey = z.string().regex(/^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,15}$/);
// The address of a task in the API and in links: its UUID or its key.
export const TaskRef = z.union([Id, TaskKey]);
export const MAX_ASSIGNEES = 10;
const TaskTitle = Label(200);
// A calendar day (no time of day, no time zone): due on that date wherever the person is.
const DueDate = z.iso
  .date()
  .refine((d) => d >= "2000-01-01" && d <= "2199-12-31", "Срок вне допустимого диапазона");
const Assignees = z
  .array(Id)
  .max(MAX_ASSIGNEES)
  .refine((ids) => new Set(ids).size === ids.length, "Исполнитель указан дважды");

// Rich description: the JSON document of the editor (Tiptap StarterKit) restricted to these nodes and
// marks. No HTML is ever stored or parsed; links may only point to http(s) and mailto; attributes
// outside this list are dropped. jsonb rejects NUL and lone surrogates, so they are refused here.
export type RichMark =
  { type: "bold" | "italic" | "strike" | "code" | "underline" } | { type: "link"; attrs: { href: string } };
export type RichTextNode = { type: "text"; text: string; marks?: RichMark[] | undefined };
export type RichInline = RichTextNode | { type: "hardBreak" };
export type RichListItem = { type: "listItem"; content: RichBlock[] };
export type RichBlock =
  | { type: "paragraph"; content?: RichInline[] | undefined }
  | { type: "heading"; attrs: { level: 1 | 2 | 3 }; content?: RichInline[] | undefined }
  | {
      type: "codeBlock";
      attrs?: { language: string | null } | undefined;
      content?: { type: "text"; text: string }[] | undefined;
    }
  | { type: "blockquote"; content: RichBlock[] }
  | { type: "bulletList"; content: RichListItem[] }
  | { type: "orderedList"; attrs?: { start: number } | undefined; content: RichListItem[] }
  | { type: "horizontalRule" };
export type RichDocument = { type: "doc"; content: RichBlock[] };
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => !/[\u0000\p{Cs}]/u.test(s), "Недопустимые символы");
const Mark = z.union([
  z.object({ type: z.enum(["bold", "italic", "strike", "code", "underline"]) }),
  z.object({
    type: z.literal("link"),
    attrs: z.object({
      href: z
        .string()
        .max(2000)
        .regex(/^(https?:\/\/|mailto:)[^\s\p{Cc}\p{Cs}]+$/iu),
    }),
  }),
]);
const TextNode = z.object({
  type: z.literal("text"),
  text: text(10000),
  marks: z.array(Mark).max(6).optional(),
});
const Inline = z.discriminatedUnion("type", [TextNode, z.object({ type: z.literal("hardBreak") })]);
const inline = z.array(Inline).max(5000).optional();
export const RichBlockSchema: z.ZodType<RichBlock> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("paragraph"), content: inline }),
    z.object({
      type: z.literal("heading"),
      attrs: z.object({ level: z.union([z.literal(1), z.literal(2), z.literal(3)]) }),
      content: inline,
    }),
    z.object({
      type: z.literal("codeBlock"),
      attrs: z
        .object({
          language: z
            .string()
            .max(40)
            .regex(/^[\w+#.-]*$/)
            .nullable(),
        })
        .optional(),
      content: z
        .array(z.object({ type: z.literal("text"), text: text(100000) }))
        .max(1000)
        .optional(),
    }),
    z.object({ type: z.literal("blockquote"), content: z.array(RichBlockSchema).min(1).max(1000) }),
    z.object({ type: z.literal("bulletList"), content: z.array(RichListItemSchema).min(1).max(1000) }),
    z.object({
      type: z.literal("orderedList"),
      attrs: z.object({ start: z.number().int().min(0).max(1_000_000) }).optional(),
      content: z.array(RichListItemSchema).min(1).max(1000),
    }),
    z.object({ type: z.literal("horizontalRule") }),
  ]),
);
// As in the editor's schema, a list item starts with a paragraph.
export const RichListItemSchema: z.ZodType<RichListItem> = z.lazy(() =>
  z
    .object({ type: z.literal("listItem"), content: z.array(RichBlockSchema).min(1).max(1000) })
    .refine((item) => item.content[0]?.type === "paragraph", "Пункт списка начинается с абзаца"),
);
const RichDocumentShape = z.object({ type: z.literal("doc"), content: z.array(RichBlockSchema).max(2000) });
const MAX_DESCRIPTION_BYTES = 100_000;
// Checked before the structure, without recursion: a deeply nested body cannot exhaust the stack.
function withinLimits(value: unknown) {
  const stack: [unknown, number][] = [[value, 1]];
  for (let nodes = 0; stack.length; nodes++) {
    const [item, depth] = stack.pop()!;
    if (depth > 64 || nodes > 50_000) return false;
    if (item && typeof item === "object")
      for (const child of Object.values(item)) stack.push([child, depth + 1]);
  }
  return new TextEncoder().encode(JSON.stringify(value)).length <= MAX_DESCRIPTION_BYTES;
}
export const RichDocumentSchema = z
  .unknown()
  .refine(withinLimits, "Описание слишком большое")
  .pipe(RichDocumentShape);

export const TaskPersonSchema = z.strictObject({
  id: Id,
  name: z.string(),
  // Still an enabled member who can read the project; an assignment outlives the membership.
  active: z.boolean(),
});
export const TaskSchema = z.strictObject({
  id: Id,
  key: TaskKey,
  boardId: Id.optional(),
  columnId: Id.optional(),
  boardArchived: z.boolean().optional(),
  cover: z.enum(["purple", "blue", "orange", "sage", "rose", "sand"]).nullable().optional(),
  archived: z.boolean().optional(),
  deleted: z.boolean().optional(),
  parentId: Id.nullable().optional(),
  completionPolicy: CompletionPolicy.optional(),
  checklistProgress: TaskProgressSchema.optional(),
  subtaskProgress: TaskProgressSchema.optional(),
  // F-011: values of the active fields shown on board cards, in the order of the fields.
  stickers: z.array(TaskFieldValueSchema).optional(),
  clocks: z.array(TaskClockSchema).max(2).optional(),
  projectId: Id,
  title: z.string().min(1).max(200),
  status: TaskStatus,
  type: TaskType,
  priority: TaskPriority,
  dueDate: z.iso.date().nullable(),
  startDate: z.iso.date().nullable().optional(),
  milestone: z.boolean().optional(),
  assignees: z.array(TaskPersonSchema),
  version: Version,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
// The card adds what lists do not carry: the description, the followers and the author.
export const TaskCardSchema = TaskSchema.extend({
  description: RichDocumentSchema.nullable(),
  followers: z.array(TaskPersonSchema),
  createdBy: Id.nullable(),
  // F-011: every stored value, archived fields included (their values outlive the archive).
  fields: z.array(TaskFieldValueSchema).optional(),
});
export const CreateTaskSchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({
    projectId: Id,
    sourcePageId: Id.optional(),
    parentId: Id.optional(),
    boardId: Id.optional(),
    columnId: Id.optional(),
    title: TaskTitle,
    description: RichDocumentSchema.optional(),
    type: TaskType.optional(),
    priority: TaskPriority.optional(),
    dueDate: DueDate.optional(),
    startDate: DueDate.optional(),
    milestone: z.boolean().optional(),
    assigneeIds: Assignees.optional(),
  }),
});
// Every field is optional; null clears the description or the due date. assigneeIds replaces the set.
export const UpdateTaskSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z
    .strictObject({
      title: TaskTitle.optional(),
      cover: z.enum(["purple", "blue", "orange", "sage", "rose", "sand"]).nullable().optional(),
      parentId: Id.nullable().optional(),
      completionPolicy: CompletionPolicy.optional(),
      description: RichDocumentSchema.nullable().optional(),
      type: TaskType.optional(),
      priority: TaskPriority.optional(),
      dueDate: DueDate.nullable().optional(),
      startDate: DueDate.nullable().optional(),
      milestone: z.boolean().optional(),
      status: TaskStatus.optional(),
      assigneeIds: Assignees.optional(),
      // F-011: custom field values by field ID; null clears a value.
      fields: TaskFieldsInput.optional(),
    })
    .refine(nonEmpty, "At least one field is required"),
});
// Following is personal and does not change the task's version: anyone who reads the task follows or
// stops following it; adding or removing someone else needs edit_fields.
export const FollowTaskSchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({ userId: Id, following: z.boolean() }),
});
export type Task = z.infer<typeof TaskSchema>;
export type TaskCard = z.infer<typeof TaskCardSchema>;
export type TaskPerson = z.infer<typeof TaskPersonSchema>;
export type CreateTask = z.infer<typeof CreateTaskSchema>;
export type UpdateTask = z.infer<typeof UpdateTaskSchema>;
export type FollowTask = z.infer<typeof FollowTaskSchema>;
