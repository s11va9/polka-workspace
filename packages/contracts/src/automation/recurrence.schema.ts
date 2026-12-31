import { z } from "zod";
// Finite schedules keep previews and recovery bounded. One local wall time per day.
const Day = z
  .string()
  .regex(/^2[01]\d{2}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v + "T00:00:00Z");
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Укажите существующую дату между 2000 и 2199 годами");
const Zone = z
  .string()
  .max(100)
  .regex(/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)*$/)
  .refine((v) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: v });
      return true;
    } catch {
      return false;
    }
  }, "Укажите часовой пояс IANA");
export const RecurrencePatternSchema = z
  .strictObject({
    startDate: Day,
    time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
    timeZone: Zone,
    frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
    interval: z.number().int().min(1).max(52).default(1),
    endDate: Day,
    count: z.number().int().min(1).max(1000).nullable().default(null),
    weekdays: z
      .array(z.enum(["MO", "TU", "WE", "TH", "FR", "SA", "SU"]))
      .max(7)
      .default([]),
    monthDays: z
      .array(
        z
          .number()
          .int()
          .min(-31)
          .max(31)
          .refine((n) => n !== 0),
      )
      .max(31)
      .default([]),
    excludeDates: z.array(Day).max(100).default([]),
  })
  .superRefine((v, c) => {
    const fail = (path: string, message: string) => c.addIssue({ code: "custom", path: [path], message });
    const days = (Date.parse(v.endDate + "T00:00:00Z") - Date.parse(v.startDate + "T00:00:00Z")) / 86400000;
    if (days < 0 || days > 1830)
      fail("endDate", "Конец не раньше начала; горизонт не больше пяти лет (1830 дней)");
    if (v.weekdays.length && v.frequency !== "WEEKLY")
      fail("weekdays", "Дни недели задаются для еженедельного повторения");
    if (v.monthDays.length && v.frequency !== "MONTHLY")
      fail("monthDays", "Дни месяца задаются для ежемесячного повторения");
    for (const k of ["weekdays", "monthDays", "excludeDates"] as const)
      if (new Set<string | number>(v[k]).size !== v[k].length) fail(k, "Повторяющиеся значения недопустимы");
    if (v.excludeDates.some((d) => d < v.startDate || d > v.endDate))
      fail("excludeDates", "Исключения должны быть внутри расписания");
  });
export type RecurrencePattern = z.infer<typeof RecurrencePatternSchema>;
