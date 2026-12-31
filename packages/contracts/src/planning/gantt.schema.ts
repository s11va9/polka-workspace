import { z } from "zod";
import { Id, Version } from "../common.ts";
import { QueryRequestSchema, TaskQueryPageSchema } from "../views/query.schema.ts";
export const GanttQuerySchema = QueryRequestSchema.extend({
  window: z
    .strictObject({ from: z.iso.date(), to: z.iso.date() })
    .refine((d) => d.from <= d.to)
    .optional(),
});
export const ScheduleOverviewQuerySchema = z.strictObject({
  spec: QueryRequestSchema.shape.spec,
  week: z.iso.date().optional(),
  after: Id.optional(),
});
export const ScheduleOverviewSchema = z.strictObject({
  first: z.iso.date().nullable(),
  last: z.iso.date().nullable(),
  items: z
    .array(
      z.strictObject({
        id: Id,
        key: z.string(),
        title: z.string(),
        boardId: Id,
        start: z.iso.date(),
        end: z.iso.date(),
        milestone: z.boolean(),
        assignees: z.array(z.strictObject({ id: Id, name: z.string() })),
      }),
    )
    .max(250),
  next: Id.nullable(),
});
export type ScheduleOverviewQuery = z.infer<typeof ScheduleOverviewQuerySchema>;
export type ScheduleOverview = z.infer<typeof ScheduleOverviewSchema>;
export const ScheduleEndpointSchema = z.strictObject({
  id: Id,
  key: z.string(),
  title: z.string(),
  version: Version,
  startDate: z.iso.date().nullable(),
  dueDate: z.iso.date().nullable(),
  milestone: z.boolean(),
});
export const ScheduleEdgeSchema = z.strictObject({
  id: Id,
  from: ScheduleEndpointSchema.nullable(),
  to: ScheduleEndpointSchema.nullable(),
});
export const GanttDependencySchema = ScheduleEdgeSchema.extend({
  state: z.enum(["satisfied", "violated", "undated", "restricted"]),
});
export const GanttPageSchema = TaskQueryPageSchema.extend({
  dependencies: z.array(GanttDependencySchema).max(1000),
  dependenciesTruncated: z.boolean(),
});
export type ScheduleEdge = z.infer<typeof ScheduleEdgeSchema>;
export type GanttDependency = z.infer<typeof GanttDependencySchema>;
export type GanttPage = z.infer<typeof GanttPageSchema>;
export type GanttQuery = z.infer<typeof GanttQuerySchema>;
