import { z } from "zod";
import { Id, LanguageSchema } from "../common.ts";
import { PageCreateSchema, PageResultSchema } from "./pages.schema.ts";
import { ContentSequence } from "./docversions.schema.ts";
export const BuiltinTemplateKey = z.enum(["meeting", "decision", "brief"]);
const Content = z.strictObject({ type: z.literal("doc"), content: z.array(z.unknown()).max(10000) });
export const BuiltinTemplateSchema = z.strictObject({
  key: BuiltinTemplateKey,
  name: z.string(),
  content: Content,
});
export const TemplateCardSchema = z.strictObject({
  id: Id,
  pageId: Id,
  name: z.string().max(120),
  createdBy: Id,
  createdAt: z.iso.datetime(),
  schemaVersion: z.enum(["1", "2"]),
  contentSeq: ContentSequence,
  canUse: z.boolean(),
  assetCount: z.number().int().min(0).max(100).default(0),
});
export const TemplateSchema = TemplateCardSchema.extend({ content: Content });
export const TemplateQuerySchema = z.strictObject({ projectId: Id.optional(), cursor: Id.optional() });
export const TemplateListSchema = z.strictObject({
  builtins: z.array(BuiltinTemplateSchema).max(3),
  templates: z.array(TemplateCardSchema).max(50),
  nextCursor: Id.nullable(),
});
export const SaveTemplateSchema = z.strictObject({
  commandId: Id,
  expectedContentSeq: ContentSequence,
  payload: z.strictObject({ name: z.string().trim().min(1).max(120) }),
});
export const TemplateResultSchema = z.strictObject({ id: Id });
export const TemplateReferenceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("builtin"),
    key: BuiltinTemplateKey,
    initialLanguage: LanguageSchema.optional(),
  }),
  z.strictObject({ kind: z.literal("saved"), id: Id }),
]);
export const PageFromTemplateSchema = PageCreateSchema.extend({ template: TemplateReferenceSchema });
export type SaveTemplate = z.infer<typeof SaveTemplateSchema>;
export type TemplateQuery = z.infer<typeof TemplateQuerySchema>;
export type PageFromTemplate = z.infer<typeof PageFromTemplateSchema>;
export type TemplateReference = z.infer<typeof TemplateReferenceSchema>;

export const TemplateCloneSchema = z.strictObject({
  cloneId: Id,
  state: z.enum(["copying", "paused", "ready", "published", "failed", "cancelled"]),
  totalAssets: z.number().int().min(1).max(100),
  completedAssets: z.number().int().min(0).max(100),
  page: PageResultSchema.nullable(),
  error: z
    .enum(["access", "source_changed", "malware", "checksum", "content_type", "size", "expired"])
    .nullable(),
});
export const TemplateCreateResultSchema = z.union([PageResultSchema, TemplateCloneSchema]);
export const CancelTemplateCloneSchema = z.strictObject({ commandId: Id });
export type TemplateClone = z.infer<typeof TemplateCloneSchema>;

export const ContinueTemplateCloneSchema = z.strictObject({});
