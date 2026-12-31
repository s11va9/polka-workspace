import { z } from "zod";
import { Id, Version, Label } from "../common.ts";
import { RecurrencePatternSchema } from "./recurrence.schema.ts";
import { WorkTemplateApplySchema, WorkTemplateResultSchema } from "./templates.schema.ts";
export const RecurrenceConfigSchema = z.strictObject({
  name: Label(100),
  templateId: Id,
  payload: WorkTemplateApplySchema.shape.payload,
  pattern: RecurrencePatternSchema,
});
export const RecurrenceSchema = RecurrenceConfigSchema.extend({
  id: Id,
  projectId: Id,
  ownerId: Id,
  version: Version,
  state: z.enum(["active", "paused", "suspended", "completed", "archived"]),
  nextAt: z.iso.datetime().nullable(),
  reason: z.enum(["access_changed", "invalid_intent", "worker_failed"]).nullable(),
  canEdit: z.boolean(),
  canPause: z.boolean(),
});
export const RecurrenceCreateSchema = z.strictObject({ commandId: Id, payload: RecurrenceConfigSchema });
export const RecurrenceCommandSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("configure"), config: RecurrenceConfigSchema }),
    z.strictObject({ action: z.enum(["pause", "resume", "archive"]) }),
  ]),
});
export const RecurrenceListSchema = z.strictObject({
  schedules: z.array(RecurrenceSchema).max(50),
  nextCursor: Id.nullable(),
});
export const RecurrenceRunSchema = z.strictObject({
  id: Id,
  instant: z.iso.datetime(),
  date: z.string(),
  state: z.enum(["pending", "completed", "cancelled"]),
  result: WorkTemplateResultSchema.nullable(),
});
export const RecurrenceHistorySchema = z.strictObject({ runs: z.array(RecurrenceRunSchema).max(20) });
export const RecurrencePreviewSchema = z.strictObject({
  pattern: RecurrencePatternSchema,
  from: z.iso.datetime(),
});
export const RecurrenceDatesSchema = z.strictObject({
  dates: z.array(z.strictObject({ instant: z.iso.datetime(), local: z.string(), date: z.string() })).max(20),
});
export type RecurrenceConfig = z.infer<typeof RecurrenceConfigSchema>;
export type RecurrenceCreate = z.infer<typeof RecurrenceCreateSchema>;
export type RecurrenceCommand = z.infer<typeof RecurrenceCommandSchema>;
export type Recurrence = z.infer<typeof RecurrenceSchema>;
