import { z } from "zod";
import { Id } from "../common.ts";
export const SearchKindSchema = z.enum(["task", "page", "project"]);
export const SearchQuerySchema = z.strictObject({
  q: z.string().trim().min(2).max(160),
  kind: SearchKindSchema.optional(),
  projectId: Id.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(1000).default(0),
});
export const SearchItemSchema = z.strictObject({
  kind: SearchKindSchema,
  id: Id,
  title: z.string(),
  snippet: z.string().max(240),
  key: z.string().nullable(),
  projectId: Id.nullable(),
  projectName: z.string().nullable(),
});
export const SearchResultSchema = z.strictObject({
  items: z.array(SearchItemSchema).max(50),
  total: z.number().int().nonnegative(),
  nextOffset: z.number().int().nullable(),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;
export type SearchItem = z.infer<typeof SearchItemSchema>;
