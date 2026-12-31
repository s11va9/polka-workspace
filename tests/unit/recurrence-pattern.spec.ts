import { describe, it, expect } from "vitest";
import { RecurrencePatternSchema } from "@polka/contracts";
import {
  compileRecurrence,
  previewRecurrence,
  nextRecurrence,
  planRecurrenceCatchUp,
} from "../../packages/automation-runtime/src/pattern.js";
const p = (extra: Record<string, unknown> = {}) =>
  RecurrencePatternSchema.parse({
    startDate: "2026-03-07",
    time: "09:00",
    timeZone: "America/New_York",
    frequency: "DAILY",
    endDate: "2026-03-12",
    ...extra,
  });
describe("bounded recurrence pattern", () => {
  it("keeps wall time across spring/fall with distinct stable UTC keys", () => {
    const spring = previewRecurrence(p(), "2026-03-01T00:00:00Z", 3);
    expect(spring.map((d) => d.instant)).toEqual([
      "2026-03-07T14:00:00.000Z",
      "2026-03-08T13:00:00.000Z",
      "2026-03-09T13:00:00.000Z",
    ]);
    const fall = previewRecurrence(
      p({ startDate: "2026-10-31", endDate: "2026-11-03" }),
      "2026-10-01T00:00:00Z",
      3,
    );
    expect(fall.map((d) => d.instant)).toEqual([
      "2026-10-31T13:00:00.000Z",
      "2026-11-01T14:00:00.000Z",
      "2026-11-02T14:00:00.000Z",
    ]);
  });
  it("skips generated gaps, rejects nonexistent DTSTART and chooses the first fold", () => {
    const gap = previewRecurrence(p({ time: "02:30", count: 3 }), "2026-03-01T00:00:00Z");
    expect(gap.map((d) => d.date)).toEqual(["2026-03-07", "2026-03-09", "2026-03-10"]);
    expect(() => compileRecurrence(p({ startDate: "2026-03-08", time: "02:30" }))).toThrow(/не существует/);
    expect(() =>
      compileRecurrence(p({ startDate: "2011-12-29", endDate: "2011-12-30", timeZone: "Pacific/Apia" })),
    ).toThrow(/окончания не существует/);
    const fold = previewRecurrence(
      p({ startDate: "2026-10-31", endDate: "2026-11-03", time: "01:30" }),
      "2026-10-01T00:00:00Z",
      3,
    );
    expect(fold[1]!.instant).toBe("2026-11-01T05:30:00.000Z");
  });
  it("COUNT includes excluded candidates while EXDATE suppresses output", () => {
    expect(
      previewRecurrence(p({ count: 3, excludeDates: ["2026-03-08"] }), "2026-03-01T00:00:00Z").map(
        (d) => d.date,
      ),
    ).toEqual(["2026-03-07", "2026-03-09"]);
  });
  it("has phase-aligned weekly and monthly rules without manufacturing DTSTART", () => {
    const weekly = p({
      startDate: "2026-03-03",
      frequency: "WEEKLY",
      weekdays: ["MO", "FR"],
      interval: 2,
      endDate: "2026-04-01",
    });
    expect(previewRecurrence(weekly, "2026-03-01T00:00:00Z", 4).map((d) => d.date)).toEqual([
      "2026-03-06",
      "2026-03-16",
      "2026-03-20",
      "2026-03-30",
    ]);
    expect(
      previewRecurrence(
        p({ startDate: "2026-01-31", frequency: "MONTHLY", monthDays: [31], endDate: "2026-05-31" }),
        "2026-01-01T00:00:00Z",
      ).map((d) => d.date),
    ).toEqual(["2026-01-31", "2026-03-31", "2026-05-31"]);
    expect(
      previewRecurrence(
        p({ startDate: "2028-01-01", frequency: "MONTHLY", monthDays: [-1], endDate: "2028-03-31" }),
        "2028-01-01T00:00:00Z",
      ).map((d) => d.date),
    ).toEqual(["2028-01-31", "2028-02-29", "2028-03-31"]);
  });
  it("honours end of day in the zone, finite COUNT/end intersection and inclusive seek", () => {
    const r = p({ timeZone: "Pacific/Honolulu", time: "23:00", endDate: "2026-03-08", count: 1000 });
    expect(previewRecurrence(r, "2026-03-01T00:00:00Z").map((d) => d.instant)).toEqual([
      "2026-03-08T09:00:00.000Z",
      "2026-03-09T09:00:00.000Z",
    ]);
    expect(nextRecurrence(r, "2026-03-08T09:00:00Z", true)?.instant).toBe("2026-03-08T09:00:00.000Z");
    expect(nextRecurrence(r, "2026-03-08T09:00:00Z")?.instant).toBe("2026-03-09T09:00:00.000Z");
    expect(nextRecurrence(r, "2026-03-09T09:00:00Z")).toBeNull();
  });
  it("bounded catch-up makes progress, preserves the next instant, exhausts, and rejects a corrupt cursor", () => {
    const r = p({ timeZone: "UTC" });
    const pass = planRecurrenceCatchUp(r, "2026-03-07T09:00:00.000Z", "2026-03-12T10:00:00Z");
    expect(pass.due).toHaveLength(3);
    expect(pass.nextInstant).toBe("2026-03-10T09:00:00.000Z");
    const end = planRecurrenceCatchUp(r, pass.nextInstant!, "2026-03-12T10:00:00Z");
    expect(end.due).toHaveLength(3);
    expect(end.nextInstant).toBeNull();
    expect(planRecurrenceCatchUp(r, "2026-03-07T09:00:00.000Z", "2026-03-07T08:00:00Z").due).toHaveLength(0);
    expect(() => planRecurrenceCatchUp(r, "2026-03-07T09:00:01.000Z", "2026-03-12T10:00:00Z")).toThrow(
      /не соответствует/,
    );
  });
  it("rejects arbitrary RRULE, invalid dates/zones, excessive horizon, unbounded previews and mismatched filters", () => {
    for (const extra of [
      { rrule: "FREQ=SECONDLY" },
      { startDate: "2026-02-31" },
      { timeZone: "UTC\nRRULE:FREQ=SECONDLY" },
      { timeZone: "No/Such_Zone" },
      { interval: 0 },
      { count: 0 },
      { endDate: "2036-03-07" },
      { weekdays: ["MO"] },
      { monthDays: [0] },
      { excludeDates: ["2026-03-08", "2026-03-08"] },
    ])
      expect(() => p(extra)).toThrow();
    expect(() => previewRecurrence(p(), "2026-03-01T00:00:00Z", 21)).toThrow();
    expect(() => previewRecurrence(p(), "2026-02-31T00:00:00Z")).toThrow();
  });
  it("returns at most twenty outputs even for a five-year daily rule", () => {
    expect(
      previewRecurrence(
        p({ startDate: "2026-01-01", endDate: "2030-12-31", timeZone: "UTC" }),
        "2026-01-01T00:00:00Z",
        20,
      ),
    ).toHaveLength(20);
  });
});
