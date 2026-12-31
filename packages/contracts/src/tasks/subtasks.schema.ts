import { z } from "zod";
import { Id, Version, Label, nonEmpty } from "../common.ts";
export const CompletionPolicy = z.enum(["block", "allow_open"]);
export const TaskProgressSchema = z.strictObject({
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export const ChecklistDate = z.iso
  .date()
  .refine((d) => d >= "2000-01-01" && d <= "2199-12-31", "Срок вне допустимого диапазона");
const ItemText = Label(300).refine((s) => !/[\p{Cs}]/u.test(s), "Недопустимые символы");
const TaskLink = z.strictObject({
  id: Id,
  key: z.string(),
  title: z.string(),
  status: z.enum(["todo", "doing", "done"]),
  version: Version,
});
export const TaskStructureSchema = z.strictObject({
  taskId: Id,
  version: Version,
  completionPolicy: CompletionPolicy,
  parent: TaskLink.nullable(),
  children: z.array(TaskLink).max(200),
  checklist: z
    .array(
      z.strictObject({
        id: Id,
        text: z.string(),
        done: z.boolean(),
        position: z.number().int().nonnegative(),
        assignee: z.strictObject({ id: Id, name: z.string(), active: z.boolean() }).nullable(),
        dueDate: z.iso.date().nullable(),
      }),
    )
    .max(200),
});
export const ChecklistCommandSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z.discriminatedUnion("action", [
    z.strictObject({
      action: z.literal("add"),
      text: ItemText,
      assigneeId: Id.nullable().optional(),
      dueDate: ChecklistDate.nullable().optional(),
    }),
    z
      .strictObject({
        action: z.literal("update"),
        itemId: Id,
        text: ItemText.optional(),
        done: z.boolean().optional(),
        assigneeId: Id.nullable().optional(),
        dueDate: ChecklistDate.nullable().optional(),
      })
      .refine(
        (v) =>
          nonEmpty(Object.fromEntries(Object.entries(v).filter(([k]) => k !== "action" && k !== "itemId"))),
        "Нет изменений",
      ),
    z.strictObject({ action: z.literal("remove"), itemId: Id }),
    z.strictObject({
      action: z.literal("reorder"),
      itemIds: z
        .array(Id)
        .max(200)
        .refine((ids) => new Set(ids).size === ids.length, "Повтор ID"),
    }),
  ]),
});
export type TaskStructure = z.infer<typeof TaskStructureSchema>;
export type ChecklistCommand = z.infer<typeof ChecklistCommandSchema>;
