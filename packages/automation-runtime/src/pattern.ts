import { RRuleTemporal } from "rrule-temporal";
import { RecurrencePatternSchema, type RecurrencePattern } from "@polka/contracts";
import { DomainError } from "@polka/kernel";
export const MAX_PREVIEW = 20;
export const MAX_CATCH_UP = 3;
export type Occurrence = { instant: string; local: string; date: string };
const basic = (day: string, time: string) => day.replaceAll("-", "") + "T" + time.replaceAll(":", "") + "00";
function wall(day: string, time: string, zone: string) {
  return new RRuleTemporal({
    rruleString: `DTSTART;TZID=${zone}:${basic(day, time)}\nRRULE:FREQ=DAILY;COUNT=1`,
    strict: true,
  }).options().dtstart;
}
export function compileRecurrence(input: RecurrencePattern) {
  const p = RecurrencePatternSchema.parse(input);
  const start = wall(p.startDate, p.time, p.timeZone);
  // Explicit DTSTART must not silently shift a nonexistent spring-forward wall time.
  if (
    !start
      .toPlainDateTime()
      .toString()
      .startsWith(p.startDate + "T" + p.time)
  )
    throw new DomainError(
      "invalid_recurrence_time",
      400,
      "Время начала не существует в этом часовом поясе. Выберите другое время.",
    );
  // Resolve the end in the schedule's zone. UTC midnight would cut off late local occurrences.
  const last = wall(p.endDate, "23:59", p.timeZone);
  if (last.toPlainDate().toString() !== p.endDate)
    throw new DomainError(
      "invalid_recurrence_time",
      400,
      "Дата окончания не существует в этом часовом поясе",
    );
  const end = last.epochMilliseconds + 59999;
  const parts = [`FREQ=${p.frequency}`, `INTERVAL=${p.interval}`, "WKST=MO"];
  if (p.count !== null) parts.push(`COUNT=${p.count}`);
  else
    parts.push(
      `UNTIL=${new Date(end - (end % 1000)).toISOString().replaceAll("-", "").replaceAll(":", "").replace(".000", "")}`,
    );
  if (p.weekdays.length) parts.push(`BYDAY=${[...p.weekdays].sort().join(",")}`);
  if (p.monthDays.length) parts.push(`BYMONTHDAY=${[...p.monthDays].sort((a, b) => a - b).join(",")}`);
  const text =
    `DTSTART;TZID=${p.timeZone}:${basic(p.startDate, p.time)}\nRRULE:${parts.join(";")}` +
    (p.excludeDates.length
      ? `\nEXDATE;TZID=${p.timeZone}:${[...p.excludeDates]
          .sort()
          .map((d) => basic(d, p.time))
          .join(",")}`
      : "");
  return {
    pattern: p,
    rrule: text,
    start: start.epochMilliseconds,
    end,
    rule: new RRuleTemporal({
      rruleString: text,
      strict: true,
      cache: false,
      includeDtstart: false,
      maxIterations: 4096,
      maxCandidateEvaluations: 16384,
    }),
  };
}
// No all(): every query has a finite five-year civil-date boundary and engine work caps.
function bounded(input: RecurrencePattern, from: string) {
  const t = Date.parse(from);
  if (
    !Number.isFinite(t) ||
    new Date(t).toISOString().slice(0, 19) !== from.slice(0, 19) ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(from)
  )
    throw new DomainError("invalid_recurrence_cursor", 400, "Курсор повторения должен быть временем UTC");
  const c = compileRecurrence(input);
  if (t > c.end) return [];
  try {
    return c.rule.between(new Date(Math.max(t, c.start)), new Date(c.end), true).map((d) => ({
      instant: new Date(d.epochMilliseconds).toISOString(),
      local: d.toString(),
      date: d.toPlainDate().toString(),
    }));
  } catch {
    throw new DomainError(
      "recurrence_limit",
      400,
      "Расписание слишком сложное. Уменьшите период или число повторений.",
    );
  }
}
export function previewRecurrence(input: RecurrencePattern, from: string, limit = 10): Occurrence[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PREVIEW)
    throw new DomainError("recurrence_limit", 400, "Можно посмотреть от 1 до 20 повторений");
  return bounded(input, from).slice(0, limit);
}
export function nextRecurrence(
  input: RecurrencePattern,
  after: string,
  inclusive = false,
): Occurrence | null {
  const first = bounded(input, after);
  return first.find((x) => inclusive || Date.parse(x.instant) > Date.parse(after)) ?? null;
}
// Worker persists nextInstant. Each pass drains at most three overdue instances, never a storm.
export function planRecurrenceCatchUp(input: RecurrencePattern, nextInstant: string, now: string) {
  const time = Date.parse(now);
  if (!Number.isFinite(time))
    throw new DomainError("invalid_recurrence_cursor", 400, "Неверное время проверки");
  const occurrences = bounded(input, nextInstant);
  if (!occurrences.length || occurrences[0]!.instant !== new Date(nextInstant).toISOString())
    throw new DomainError(
      "invalid_recurrence_cursor",
      409,
      "Сохранённое повторение не соответствует расписанию",
    );
  const due = occurrences.filter((x) => Date.parse(x.instant) <= time).slice(0, MAX_CATCH_UP);
  return { due, nextInstant: occurrences[due.length]?.instant ?? null };
}
