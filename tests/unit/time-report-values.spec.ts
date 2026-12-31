import { describe, it, expect } from "vitest";
import {
  reportPeriods,
  shortDuration,
  sharePercent,
} from "../../apps/web/src/features/time/estimates/report-values.js";
describe("time report presentation", () => {
  it("selects the week starting on the local Monday, including at a year boundary", () => {
    const now = new Date("2026-01-01T04:30:00Z");
    expect(reportPeriods("America/New_York", now)[1]).toMatchObject({
      fromDate: "2025-12-29",
      toDate: "2025-12-31",
    });
    expect(reportPeriods("Asia/Bangkok", now)[2]).toMatchObject({
      fromDate: "2026-01-01",
      toDate: "2026-01-01",
    });
    expect(reportPeriods("Pacific/", now)).toEqual([]);
  });
  it("omits zero units without hiding seconds or losing precision", () => {
    expect(shortDuration("61")).toBe("1 мин 1 с");
    expect(shortDuration("0")).toBe("0 с");
    expect(shortDuration("90019")).toBe("25 ч 19 с");
    expect(shortDuration("3240000")).toBe("900 ч");
    expect(sharePercent("1000000000000000001", "4000000000000000004")).toBe(25);
    expect(sharePercent("0", "0")).toBe(0);
  });
});
