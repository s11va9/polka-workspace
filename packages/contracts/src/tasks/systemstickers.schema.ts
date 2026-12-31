import { z } from "zod";
import { Id, Version } from "../common.ts";
export const ClockKindSchema = z.enum(["stopwatch", "countdown"]);
export const TaskClockSchema = z.strictObject({
  kind: ClockKindSchema,
  version: Version,
  state: z.enum(["running", "paused", "disabled", "expired"]),
  elapsedMs: z.number().int().min(0).max(315360000000),
  remainingMs: z.number().int().nonnegative().nullable(),
  durationSeconds: z.number().int().min(1).max(31536000).nullable(),
  serverNow: z.iso.datetime(),
});
export const TaskClocksSchema = z.strictObject({ clocks: z.array(TaskClockSchema).max(2) });
export const TaskClockCommandSchema = z.strictObject({
  commandId: Id,
  // Zero means that this kind has not yet been configured. Tombstones retain
  // their version, so remove/re-add cannot bypass CAS with an old version.
  expectedVersion: z.number().int().min(0).max(2147483646),
  payload: z
    .strictObject({
      kind: ClockKindSchema,
      action: z.enum(["start", "pause", "reset", "remove"]),
      durationSeconds: z.number().int().min(1).max(31536000).optional(),
    })
    .refine(
      (p) =>
        p.durationSeconds === undefined ||
        (p.kind === "countdown" && (p.action === "start" || p.action === "reset")),
      "Длительность задают при запуске или сбросе обратного таймера",
    ),
});
export type TaskClock = z.infer<typeof TaskClockSchema>;
export type TaskClockCommand = z.infer<typeof TaskClockCommandSchema>;

export const NumberTotalSchema = z.strictObject({
  columnId: Id,
  fieldId: Id,
  name: z.string().max(60),
  sum: z
    .string()
    .max(1000)
    .regex(/^-?\d+(?:\.\d+)?$/),
  values: z.number().int().nonnegative(),
});
export type NumberTotal = z.infer<typeof NumberTotalSchema>;
