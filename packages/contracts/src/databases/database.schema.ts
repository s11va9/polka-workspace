import { z } from "zod";
import { Id, Version, Label } from "../common.ts";
const Key = Id.toLowerCase();
export const DATABASE_LIMITS = {
  databasesPerPage: 50,
  activeProperties: 50,
  properties: 100,
  options: 100,
  choices: 20,
  records: 10000,
  pageSize: 50,
} as const;
export const DatabasePropertyTypeSchema = z.enum([
  "text",
  "number",
  "date",
  "select",
  "multiselect",
  "person",
  "checkbox",
  "url",
]);
export const DatabaseOptionSchema = z.strictObject({ id: Key, name: Label(80), archived: z.boolean() });
export const DatabasePropertySchema = z.strictObject({
  id: Key,
  name: Label(80),
  type: DatabasePropertyTypeSchema,
  position: z.number().int().nonnegative(),
  archived: z.boolean(),
  options: z.array(DatabaseOptionSchema).max(100),
  affectedRecords: z.number().int().nonnegative(),
});
export const DatabaseValueSchema = z.union([
  z
    .string()
    .min(1)
    .max(2000)
    .refine((v) => !v.includes("\u0000"), "Недопустимый нулевой символ"),
  z.number().finite(),
  z.boolean(),
  z.array(Key).min(1).max(20),
]);
export const DatabaseValuesSchema = z
  .record(Id, DatabaseValueSchema.nullable())
  .refine((v) => Object.keys(v).length <= 100, "Не больше 100 сохранённых значений")
  .refine(
    (v) => new Set(Object.keys(v).map((k) => k.toLowerCase())).size === Object.keys(v).length,
    "Один ID поля допускается только один раз",
  );
export const DatabaseValuesInputSchema = DatabaseValuesSchema.refine(
  (v) => Object.keys(v).length <= 50,
  "Не больше 50 значений в команде",
);
export const DatabaseSchema = z.strictObject({
  id: Key,
  sourcePageId: Key,
  title: Label(200),
  version: Version,
  archived: z.boolean(),
  properties: z.array(DatabasePropertySchema).max(100),
  canEdit: z.boolean(),
  canCreate: z.boolean(),
  canManage: z.boolean(),
});
export const DatabaseListSchema = z.array(DatabaseSchema).max(50);
export const DatabaseSourceQuerySchema = z.strictObject({
  hostPageId: Key,
  q: z
    .string()
    .trim()
    .max(200)
    .regex(/^[^\p{Cc}]*$/u)
    .default(""),
  offset: z.coerce.number().int().min(0).max(2147483597).default(0),
});
export const DatabaseSourcesSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({ id: Key, title: Label(200), pageTitle: z.string().max(200), scopeName: z.string() }),
    )
    .max(50),
  nextOffset: z.number().int().nonnegative().nullable(),
});
export const DatabaseResultSchema = z.strictObject({ id: Key, version: Version });
export const DatabaseCreateSchema = z.strictObject({
  commandId: Key,
  payload: z.strictObject({ sourcePageId: Key, title: Label(200) }),
});
export const DatabaseCommandSchema = z.strictObject({
  commandId: Key,
  expectedVersion: Version,
  payload: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("metadata"), title: Label(200), archived: z.boolean() }),
    z.strictObject({
      action: z.literal("add"),
      name: Label(80),
      type: DatabasePropertyTypeSchema,
      options: z.array(Label(80)).max(100),
    }),
    z.strictObject({
      action: z.literal("update"),
      propertyId: Key,
      name: Label(80),
      archived: z.boolean(),
      options: z
        .array(z.strictObject({ id: Key.optional(), name: Label(80), archived: z.boolean() }))
        .max(100),
      confirmAffected: z.number().int().nonnegative(),
    }),
    z.strictObject({ action: z.literal("order"), propertyIds: z.array(Key).max(100) }),
  ]),
});
export const DatabaseRecordSchema = z.strictObject({
  id: Key,
  databaseId: Key,
  pageId: Key,
  title: Label(200),
  version: Version,
  pageVersion: Version,
  archived: z.boolean(),
  values: DatabaseValuesSchema,
  people: z.array(z.strictObject({ id: Key, name: z.string(), active: z.boolean() })).max(100),
});
export const DatabaseRecordsQuerySchema = z.strictObject({
  cursor: Key.optional(),
  archived: z.enum(["true", "false"]).default("false"),
});
export const DatabaseRecordPageSchema = z.strictObject({
  records: z.array(DatabaseRecordSchema).max(50),
  nextCursor: Key.nullable(),
  total: z.number().int().nonnegative(),
  schemaVersion: Version,
});
export const DatabaseRecordResultSchema = z.strictObject({ id: Key, pageId: Key, version: Version });
export const DatabaseRecordCreateSchema = z.strictObject({
  commandId: Key,
  expectedSchemaVersion: Version,
  payload: z.strictObject({ title: Label(200), values: DatabaseValuesInputSchema }),
});
export const DatabaseRecordCommandSchema = z.strictObject({
  commandId: Key,
  expectedVersion: Version,
  expectedSchemaVersion: Version,
  payload: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("values"), values: DatabaseValuesInputSchema }),
    z.strictObject({ action: z.literal("metadata"), title: Label(200), expectedPageVersion: Version }),
    z.strictObject({ action: z.literal("archive"), archived: z.boolean(), expectedPageVersion: Version }),
  ]),
});
export type Database = z.infer<typeof DatabaseSchema>;
export type DatabaseProperty = z.infer<typeof DatabasePropertySchema>;
export type DatabaseCreate = z.infer<typeof DatabaseCreateSchema>;
export type DatabaseCommand = z.infer<typeof DatabaseCommandSchema>;
export type DatabaseRecord = z.infer<typeof DatabaseRecordSchema>;
export type DatabaseValues = z.infer<typeof DatabaseValuesSchema>;
export type DatabaseRecordCreate = z.infer<typeof DatabaseRecordCreateSchema>;
export type DatabaseRecordCommand = z.infer<typeof DatabaseRecordCommandSchema>;
export type DatabaseRecordsQuery = z.infer<typeof DatabaseRecordsQuerySchema>;
