import { z } from "zod";
import { Id, Version } from "../common.ts";
export const PageIconSchema = z.enum(["page", "book", "idea", "briefcase", "code", "note"]);
export const PageCoverSchema = z.enum(["none", "sand", "forest", "ocean", "lavender"]);
export const PageScopeSchema = z.strictObject({ projectId: Id.nullable() });
export const PageCardSchema = z.strictObject({
  id: Id,
  projectId: Id.nullable(),
  ownerId: Id.nullable(),
  parentId: Id.nullable(),
  title: z.string().min(1).max(200),
  icon: PageIconSchema,
  cover: PageCoverSchema,
  version: Version,
  archived: z.boolean(),
  hasChildren: z.boolean(),
  canEdit: z.boolean(),
  canAttach: z.boolean(),
  canMove: z.boolean(),
  canCreate: z.boolean(),
  canExport: z.boolean().default(false),
  updatedAt: z.iso.datetime(),
});
export const PageChildrenQuerySchema = z.strictObject({
  projectId: Id.optional(),
  parentId: Id.optional(),
  cursor: Id.optional(),
});
export const PageChildrenSchema = z.strictObject({
  pages: z.array(PageCardSchema).max(100),
  nextCursor: Id.nullable(),
});
export const PageCreateSchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({
    projectId: Id.nullable(),
    parentId: Id.nullable(),
    title: z.string().trim().min(1).max(200),
    icon: PageIconSchema,
    cover: PageCoverSchema,
  }),
});
export const PageResultSchema = z.strictObject({ id: Id, version: Version });
export const PageCommandSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z.discriminatedUnion("action", [
    z.strictObject({
      action: z.literal("metadata"),
      title: z.string().trim().min(1).max(200),
      icon: PageIconSchema,
      cover: PageCoverSchema,
    }),
    z.strictObject({
      action: z.literal("move"),
      projectId: Id.nullable(),
      parentId: Id.nullable(),
      beforeId: Id.nullable(),
    }),
    z.strictObject({ action: z.literal("archive"), archived: z.boolean() }),
    z.strictObject({ action: z.literal("link"), targetId: Id, remove: z.boolean() }),
  ]),
});
export const PageReferenceSchema = z.strictObject({
  id: Id,
  title: z.string(),
  type: z.enum(["page", "task"]),
  key: z.string().optional(),
  status: z.enum(["todo", "doing", "done"]).optional(),
});
export const PageReferencesSchema = z.strictObject({
  links: z.array(PageReferenceSchema).max(100),
  backlinks: z.array(PageReferenceSchema).max(100),
});
export type PageCard = z.infer<typeof PageCardSchema>;
export type PageCreate = z.infer<typeof PageCreateSchema>;
export type PageCommand = z.infer<typeof PageCommandSchema>;
export type PageChildrenQuery = z.infer<typeof PageChildrenQuerySchema>;
