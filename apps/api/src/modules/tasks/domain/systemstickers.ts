import type { TaskClock } from "@polka/contracts";
export type ClockState = {
  kind: "stopwatch" | "countdown";
  state: "running" | "paused" | "disabled";
  elapsed_ms: string | number;
  started_at: Date | null;
  duration_seconds: number | null;
  version: number;
};
export function clockView(r: ClockState, now: Date): TaskClock {
  const elapsed = Math.min(
    r.duration_seconds === null ? 315360000000 : r.duration_seconds * 1000,
    Number(r.elapsed_ms) + (r.started_at ? Math.max(0, now.getTime() - r.started_at.getTime()) : 0),
  );
  const remaining = r.duration_seconds === null ? null : Math.max(0, r.duration_seconds * 1000 - elapsed);
  return {
    kind: r.kind,
    version: r.version,
    state: r.state === "disabled" ? "disabled" : remaining === 0 ? "expired" : r.state,
    elapsedMs: elapsed,
    remainingMs: remaining,
    durationSeconds: r.duration_seconds,
    serverNow: now.toISOString(),
  };
}
