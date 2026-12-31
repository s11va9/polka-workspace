import { z } from "zod";
import { Id } from "../common.ts";
import { QuerySpecSchema } from "../views/query.schema.ts";
export const CalendarDateSchema = z.iso
  .date()
  .refine((d) => d >= "2000-01-01" && d <= "2199-12-31", "Дата вне календарного диапазона");
export const CalendarQuerySchema = z
  .strictObject({
    from: CalendarDateSchema,
    to: CalendarDateSchema,
    display: z.enum(["deadlines", "bounds", "span"]).optional(),
    spec: QuerySpecSchema,
    boardId: Id.optional(),
    cursor: z.string().max(3000).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .refine(
    (q) =>
      q.from <= q.to && (Date.parse(q.to + "T00:00:00Z") - Date.parse(q.from + "T00:00:00Z")) / 86400000 < 93,
    "Окно календаря: от 1 до 93 дней",
  );
export type CalendarQuery = z.infer<typeof CalendarQuerySchema>;
