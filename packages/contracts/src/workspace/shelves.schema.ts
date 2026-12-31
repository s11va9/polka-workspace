import { z } from "zod";
import { Id, Version, Label, nonEmpty, LanguageSchema } from "../common.ts";
import { CapabilitySchema, ProjectRoleSchema } from "../identity/acl.schema.ts";
// F-006: a shelf lists only projects with the actor's active membership; counts follow the same ACL.
export const ProjectSchema = z.object({
  id: Id,
  name: z.string(),
  taskCount: z.number().int().nonnegative(),
  role: ProjectRoleSchema,
  capabilities: z.array(CapabilitySchema),
  archived: z.boolean(),
  version: Version,
});
export const ProjectNameSchema = Label(120);
// Calculated from visible, active tasks, with no synthetic project dates.
export const ProjectSummarySchema = z.strictObject({
  projectId: Id,
  total: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  inProgress: z.number().int().nonnegative(),
  undated: z.number().int().nonnegative(),
  firstStart: z.iso.date().nullable(),
  lastDue: z.iso.date().nullable(),
  firstOpenDue: z.iso.date().nullable(),
});
export type ProjectSummary = z.infer<typeof ProjectSummarySchema>;
export const CreateProjectSchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({ name: ProjectNameSchema, initialLanguage: LanguageSchema.optional() }),
});
export const UpdateProjectSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z
    .strictObject({ name: ProjectNameSchema.optional(), archived: z.boolean().optional() })
    .refine(nonEmpty, "At least one field is required"),
});
// The person's own order of the shelf: listed projects first, in this order; the rest follow by name.
export const ShelfOrderSchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({
    projectIds: z
      .array(Id)
      .max(500)
      .refine((ids) => new Set(ids).size === ids.length, "Projects must not repeat"),
  }),
});
export type Project = z.infer<typeof ProjectSchema>;
export type CreateProject = z.infer<typeof CreateProjectSchema>;
export type UpdateProject = z.infer<typeof UpdateProjectSchema>;
export type ShelfOrder = z.infer<typeof ShelfOrderSchema>;
