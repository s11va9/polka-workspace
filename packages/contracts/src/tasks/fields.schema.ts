import { z } from "zod";
import { Id, Version, Label, nonEmpty } from "../common.ts";
// F-011: custom fields of a project and their values on tasks. A field shown on board cards is a
// "sticker". A field keeps its ID and type for life; options of select fields keep their IDs; renaming,
// hiding, reordering or archiving never deletes a value.
export const FieldType = z.enum([
  "text",
  "number",
  "date",
  "select",
  "multiselect",
  "person",
  "checkbox",
  "url",
  "sprint",
]);
export const FieldColor = z.enum(["gray", "blue", "green", "yellow", "orange", "red", "purple"]);
export const MAX_ACTIVE_FIELDS = 50;
export const MAX_FIELDS = 100;
export const MAX_OPTIONS = 100;
export const MAX_CHOICES = 20;
export const MAX_FIELD_VALUES = 50;
const SprintDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v + "T00:00:00Z");
    return (
      v >= "2000-01-01" && v <= "2199-12-31" && Number.isFinite(d.getTime()) && d.toISOString().startsWith(v)
    );
  }, "Несуществующая дата");
const Interval = { startDate: SprintDay.optional(), endDate: SprintDay.optional() };
const FieldName = Label(60);
const OptionLabel = Label(40);
export const FieldOptionSchema = z.strictObject({
  id: Id,
  label: z.string(),
  color: FieldColor,
  archived: z.boolean(),
  ...Interval,
});
export const FieldDefinitionSchema = z.strictObject({
  id: Id,
  projectId: Id,
  name: z.string(),
  type: FieldType,
  showOnCard: z.boolean(),
  position: z.number().int().nonnegative(),
  archived: z.boolean(),
  version: Version,
  options: z.array(FieldOptionSchema).max(MAX_OPTIONS),
});
// A value on the wire. The server checks it against the type of its field: text, a calendar day, an
// option ID, a person ID or a link are strings; a number; a checkbox; the option IDs of a multiselect.
export const FieldValueSchema = z.union([
  z.string().min(1).max(2000),
  z.number(),
  z.boolean(),
  z.array(Id).min(1).max(MAX_CHOICES),
]);
export const TaskFieldValueSchema = z.strictObject({
  fieldId: Id,
  value: FieldValueSchema,
  // For a person field: who it is and whether they can still read the project.
  person: z.strictObject({ id: Id, name: z.string(), active: z.boolean() }).optional(),
});
// Set or clear (null) values of a task; part of the task's update command.
export const TaskFieldsInput = z.record(Id, FieldValueSchema.nullable()).refine((fields) => {
  const n = Object.keys(fields).length;
  return n >= 1 && n <= MAX_FIELD_VALUES;
}, "От 1 до 50 полей за раз");
const uniqueLabels = (options: readonly { label: string; archived?: boolean | undefined }[]) => {
  const active = options.filter((o) => !o.archived).map((o) => o.label.toLocaleLowerCase("ru"));
  return new Set(active).size === active.length;
};
const choiceType = (type: z.infer<typeof FieldType>) =>
  type === "select" || type === "multiselect" || type === "sprint";
export const CreateFieldSchema = z.strictObject({
  commandId: Id,
  payload: z
    .strictObject({
      name: FieldName,
      type: FieldType,
      showOnCard: z.boolean().optional(),
      options: z
        .array(z.strictObject({ label: OptionLabel, color: FieldColor, ...Interval }))
        .max(MAX_OPTIONS)
        .refine(uniqueLabels, "Варианты повторяются")
        .optional(),
    })
    .refine((p) => !p.options?.length || choiceType(p.type), "Варианты бывают только у списков"),
});
// options is the whole wanted list: every existing option ID exactly once (options are archived,
// never removed), new options without an ID; the order of the list is the order of the options.
export const UpdateFieldSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z
    .strictObject({
      name: FieldName.optional(),
      showOnCard: z.boolean().optional(),
      archived: z.boolean().optional(),
      options: z
        .array(
          z.strictObject({
            id: Id.optional(),
            label: OptionLabel,
            color: FieldColor,
            archived: z.boolean().optional(),
            ...Interval,
          }),
        )
        .max(MAX_OPTIONS)
        .refine((options) => {
          const ids = options.flatMap((o) => (o.id ? [o.id] : []));
          return new Set(ids).size === ids.length;
        }, "Вариант указан дважды")
        .refine(uniqueLabels, "Варианты повторяются")
        .optional(),
    })
    .refine(nonEmpty, "Нет изменений"),
});
// Every field of the project, archived ones included, exactly once.
export const OrderFieldsSchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({
    fieldIds: z
      .array(Id)
      .max(MAX_FIELDS)
      .refine((ids) => new Set(ids).size === ids.length, "Поле указано дважды"),
  }),
});
export type FieldType = z.infer<typeof FieldType>;
export type FieldColor = z.infer<typeof FieldColor>;
export type FieldOption = z.infer<typeof FieldOptionSchema>;
export type FieldDefinition = z.infer<typeof FieldDefinitionSchema>;
export type FieldValue = z.infer<typeof FieldValueSchema>;
export type TaskFieldValue = z.infer<typeof TaskFieldValueSchema>;
export type CreateField = z.infer<typeof CreateFieldSchema>;
export type UpdateField = z.infer<typeof UpdateFieldSchema>;
export type OrderFields = z.infer<typeof OrderFieldsSchema>;
