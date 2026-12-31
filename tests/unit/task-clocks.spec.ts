import { test, expect } from "vitest";
import { clockView, type ClockState } from "../../apps/api/src/modules/tasks/domain/systemstickers.js";
const at = new Date("2026-10-12T00:00:00.000Z");
const base: ClockState = {
  kind: "stopwatch",
  state: "running",
  elapsed_ms: 2500,
  started_at: at,
  duration_seconds: null,
  version: 4,
};
test("server intervals preserve milliseconds, paused clocks never advance and a backwards clock cannot erase accumulated time", () => {
  expect(clockView(base, new Date(at.getTime() + 1200)).elapsedMs).toBe(3700);
  expect(
    clockView({ ...base, state: "paused", started_at: null }, new Date(at.getTime() + 100000)).elapsedMs,
  ).toBe(2500);
  expect(clockView(base, new Date(at.getTime() - 60000)).elapsedMs).toBe(2500);
});
test("countdown clamps at zero while tombstone remains disabled, including stale removed clocks", () => {
  const c: ClockState = { ...base, kind: "countdown", elapsed_ms: 0, duration_seconds: 1 };
  expect(clockView(c, new Date(at.getTime() + 2000))).toMatchObject({
    state: "expired",
    remainingMs: 0,
    elapsedMs: 1000,
  });
  expect(clockView({ ...c, state: "disabled", started_at: null }, at)).toMatchObject({
    state: "disabled",
    remainingMs: 1000,
  });
});
