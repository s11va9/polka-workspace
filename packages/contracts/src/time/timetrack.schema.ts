import { z } from "zod";
import { Id, Version, Label, nonEmpty } from "../common.ts";
import { LinkedTargetSchema } from "../tasks/links.schema.ts";
export const TimeInstantSchema = z.iso
  .datetime()
  .refine(
    (v) => Date.parse(v) % 1000 === 0 && v.slice(0, 4) >= "2000" && v.slice(0, 4) <= "2199",
    "Время UTC с точностью целых секунд, годы2000–2199",
  );
export const DurationSecondsSchema = z.number().int().min(1).max(86400);
export const RunningTimerSchema = z.strictObject({
  id: Id,
  version: Version,
  startedAt: TimeInstantSchema,
  task: LinkedTargetSchema.nullable(),
});
export const ActiveTimerSchema = z.strictObject({
  serverNow: TimeInstantSchema,
  timer: RunningTimerSchema.nullable(),
});
export const TimeEntrySchema = z.strictObject({
  id: Id,
  taskId: Id,
  projectId: Id,
  authorId: Id,
  timerId: Id.nullable(),
  startedAt: TimeInstantSchema,
  endedAt: TimeInstantSchema,
  durationSeconds: z.number().int().nonnegative().max(315360000),
  note: z.string().max(1000),
  voided: z.boolean(),
  version: Version,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const TimeCommandResultSchema = z.strictObject({
  timer: RunningTimerSchema.nullable(),
  entry: TimeEntrySchema.nullable(),
});
export const TimeEntriesSchema = z.strictObject({
  entries: z.array(TimeEntrySchema).max(50),
  totalSeconds: z.string().regex(/^\d+$/),
  totalEntries: z.number().int().nonnegative(),
  nextCursor: z.string().nullable(),
});
export const TimeEntriesQuerySchema = z.strictObject({ cursor: z.string().max(1000).optional() });
export const StartTimerSchema = z.strictObject({ commandId: Id });
export const TimerCommandSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z.strictObject({ action: z.enum(["stop", "cancel"]) }),
});
export const CreateTimeEntrySchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({
    startedAt: TimeInstantSchema,
    durationSeconds: DurationSecondsSchema,
    note: Label(1000).optional(),
  }),
});
export const CorrectTimeEntrySchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z
    .strictObject({
      reason: Label(500),
      startedAt: TimeInstantSchema.optional(),
      durationSeconds: DurationSecondsSchema.optional(),
      note: z
        .string()
        .max(1000)
        .regex(/^[^\p{Cc}\p{Cs}]*$/u)
        .optional(),
      voided: z.boolean().optional(),
    })
    .refine(
      (p) => nonEmpty(Object.fromEntries(Object.entries(p).filter(([k]) => k !== "reason"))),
      "Укажите исправление",
    ),
});
export type TimeEntry = z.infer<typeof TimeEntrySchema>;
export type RunningTimer = z.infer<typeof RunningTimerSchema>;
export type StartTimer = z.infer<typeof StartTimerSchema>;
export type TimerCommand = z.infer<typeof TimerCommandSchema>;
export type CreateTimeEntry = z.infer<typeof CreateTimeEntrySchema>;
export type CorrectTimeEntry = z.infer<typeof CorrectTimeEntrySchema>;
