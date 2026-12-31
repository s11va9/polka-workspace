import { z } from "zod";
import { Id, Version, Label } from "../common.ts";
import { DatabaseSchema, DatabaseValueSchema, DatabaseRecordPageSchema } from "./database.schema.ts";
const Key = Id.toLowerCase();
export const DatabaseQuerySchema = z.strictObject({
  title: z
    .string()
    .trim()
    .max(100)
    .refine((v) => !v.includes("\u0000"), "Недопустимый нулевой символ")
    .default(""),
  conditions: z
    .array(
      z.strictObject({
        propertyId: Key,
        operator: z.enum(["eq", "contains", "gt", "gte", "lt", "lte", "empty", "not_empty"]),
        value: DatabaseValueSchema.nullable(),
      }),
    )
    .max(10)
    .default([]),
  sort: z
    .array(z.strictObject({ propertyId: Key.nullable(), direction: z.enum(["asc", "desc"]) }))
    .max(3)
    .default([]),
});
export const DatabaseViewSchema = z.strictObject({
  id: Key,
  databaseId: Key,
  hostPageId: Key,
  title: Label(200),
  layout: z.enum(["table", "list", "gallery"]),
  query: DatabaseQuerySchema,
  version: Version,
  archived: z.boolean(),
  canManage: z.boolean(),
});
export const DatabaseViewListSchema = z.array(DatabaseViewSchema).max(50);
export const DatabaseViewDetailSchema = z.strictObject({ view: DatabaseViewSchema, source: DatabaseSchema });
export const DatabaseViewCreateSchema = z.strictObject({
  commandId: Key,
  payload: z.strictObject({
    databaseId: Key,
    hostPageId: Key,
    title: Label(200),
    layout: z.enum(["table", "list", "gallery"]),
    query: DatabaseQuerySchema,
  }),
});
export const DatabaseViewCommandSchema = z.strictObject({
  commandId: Key,
  expectedVersion: Version,
  payload: z.strictObject({
    title: Label(200),
    layout: z.enum(["table", "list", "gallery"]),
    query: DatabaseQuerySchema,
    archived: z.boolean(),
  }),
});
export const DatabaseViewResultSchema = z.strictObject({ id: Key, version: Version });
export const DatabaseViewCursorSchema = z.strictObject({
  recordId: Key,
  queryHash: z.string().regex(/^[0-9a-f]{64}$/),
});
export const DatabaseViewQuerySchema = z.strictObject({
  expectedViewVersion: Version,
  archived: z.boolean(),
  query: DatabaseQuerySchema.optional(),
  cursor: DatabaseViewCursorSchema.nullable(),
});
export const DatabaseViewDataSchema = z.strictObject({
  view: DatabaseViewSchema,
  source: DatabaseSchema,
  page: DatabaseRecordPageSchema.omit({ nextCursor: true }),
  nextCursor: DatabaseViewCursorSchema.nullable(),
});
export type DatabaseQuery = z.infer<typeof DatabaseQuerySchema>;
export type DatabaseView = z.infer<typeof DatabaseViewSchema>;
export type DatabaseViewCreate = z.infer<typeof DatabaseViewCreateSchema>;
export type DatabaseViewCommand = z.infer<typeof DatabaseViewCommandSchema>;
export type DatabaseViewQuery = z.infer<typeof DatabaseViewQuerySchema>;

export type DatabaseViewCursor = z.infer<typeof DatabaseViewCursorSchema>;
