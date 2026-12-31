import { z } from "zod";
import { Id } from "../common.ts";
const Seconds = z.string().regex(/^\d+$/);
const ReportPage = z.number().int().min(1).max(21474837);
const Day = z.iso.date().refine((v) => v.slice(0, 4) >= "2000" && v.slice(0, 4) <= "2199");
export const EstimateSchema = z.strictObject({
  taskId: Id,
  estimateSeconds: z.number().int().min(0).max(31536000).nullable(),
  version: z.number().int().nonnegative(),
});
export const SetEstimateSchema = z.strictObject({
  commandId: Id,
  expectedVersion: z.number().int().nonnegative(),
  payload: z.strictObject({ estimateSeconds: z.number().int().min(0).max(31536000).nullable() }),
});
export const TimeReportQuerySchema = z
  .strictObject({
    fromDate: Day,
    toDate: Day,
    timezone: z
      .string()
      .min(1)
      .max(100)
      .regex(/^(UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/),
    authorId: Id.optional(),
    rows: z.enum(["actual", "all", "missing"]).optional(),
    pages: z
      .strictObject({
        tasks: ReportPage.optional(),
        authors: ReportPage.optional(),
        entries: ReportPage.optional(),
      })
      .optional(),
  })
  .refine((v) => {
    const n = (Date.parse(v.toDate) - Date.parse(v.fromDate)) / 86400000;
    return n >= 0 && n < 366;
  }, "Период от1 до366 календарных дней");
const Source = z.strictObject({ id: Id, key: z.string(), title: z.string() });
export const TimeReportSchema = z.strictObject({
  query: TimeReportQuerySchema,
  fromInstant: z.iso.datetime(),
  toInstant: z.iso.datetime(),
  emptyCivilInterval: z.boolean(),
  actualSeconds: Seconds,
  entryCount: z.number().int().nonnegative(),
  projectEstimateSeconds: Seconds,
  projectTaskCount: z.number().int().nonnegative(),
  missingEstimateCount: z.number().int().nonnegative(),
  tasks: z
    .array(z.strictObject({ task: Source, actualSeconds: Seconds, estimateSeconds: Seconds.nullable() }))
    .max(100),
  taskCount: z.number().int().nonnegative(),
  authors: z.array(z.strictObject({ id: Id, name: z.string(), actualSeconds: Seconds })).max(100),
  authorChoices: z.array(z.strictObject({ id: Id, name: z.string() })),
  authorCount: z.number().int().nonnegative(),
  entries: z
    .array(
      z.strictObject({
        id: Id,
        version: z.number().int().positive(),
        task: Source,
        authorId: Id,
        authorName: z.string(),
        startedAt: z.iso.datetime(),
        endedAt: z.iso.datetime(),
        actualSeconds: Seconds,
      }),
    )
    .max(100),
  truncated: z.boolean(),
});
export type Estimate = z.infer<typeof EstimateSchema>;
export type SetEstimate = z.infer<typeof SetEstimateSchema>;
export type TimeReportQuery = z.infer<typeof TimeReportQuerySchema>;
export type TimeReport = z.infer<typeof TimeReportSchema>;
