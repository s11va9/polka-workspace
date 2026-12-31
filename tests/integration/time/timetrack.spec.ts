import { test, expect, afterAll } from "vitest";
import { pool } from "@polka/db";
import {
  TaskCardSchema,
  ActiveTimerSchema,
  TimeCommandResultSchema,
  TimeEntrySchema,
  TimeEntriesSchema,
} from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
async function task(jwt: string, pid: string) {
  return TaskCardSchema.parse(
    await (
      await request("/api/v1/tasks", jwt, "POST", command({ projectId: pid, title: "Трудозатраты" }))
    ).json(),
  );
}
test("single timer concurrent start/stop, exact seconds, replay/CAS and audited manual corrections without double sum", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    bob = await token("bob");
  try {
    const t = await task(jwt, f.projectId),
      start = { commandId: crypto.randomUUID() };
    const starts = await Promise.all([
      request(`/api/v1/tasks/${t.id}/time/start`, jwt, "POST", start),
      request(`/api/v1/tasks/${t.id}/time/start`, jwt, "POST", { commandId: crypto.randomUUID() }),
    ]);
    expect(starts.map((r) => r.status).sort()).toEqual([200, 409]);
    const active = ActiveTimerSchema.parse(await (await request("/api/v1/time/active", jwt)).json()).timer!;
    expect(active.task?.id).toBe(t.id);
    await pool.query(
      "UPDATE time_timers SET started_at=date_trunc('second',clock_timestamp())-interval '37 seconds' WHERE id=$1",
      [active.id],
    );
    const stop = command({ action: "stop" }, active.version),
      stop2 = command({ action: "stop" }, active.version);
    const stops = await Promise.all([
      request(`/api/v1/time/timers/${active.id}/commands`, jwt, "POST", stop),
      request(`/api/v1/time/timers/${active.id}/commands`, jwt, "POST", stop2),
    ]);
    expect(stops.map((r) => r.status).sort()).toEqual([200, 409]);
    const saved = TimeCommandResultSchema.parse(await stops.find((r) => r.status === 200)!.json());
    expect(saved.entry!.durationSeconds).toBeGreaterThanOrEqual(37);
    expect(saved.entry!.durationSeconds).toBe(
      (Date.parse(saved.entry!.endedAt) - Date.parse(saved.entry!.startedAt)) / 1000,
    );
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM time_entries WHERE timer_id=$1", [active.id])).rows[0]
        .n,
    ).toBe(1);
    // Replay the winning command: the losing command intentionally has no persisted CID.
    const stopReplay = await request(
      `/api/v1/time/timers/${active.id}/commands`,
      jwt,
      "POST",
      stops[0]!.status === 200 ? stop : stop2,
    );
    expect(stopReplay.status).toBe(200);
    expect(TimeCommandResultSchema.parse(await stopReplay.json()).entry?.id).toBe(saved.entry?.id);
    const input = command({
        startedAt: "2026-10-10T10:00:00.000Z",
        durationSeconds: 3601,
        note: "Разработка",
      }),
      manual = await request(`/api/v1/tasks/${t.id}/time/entries`, jwt, "POST", input);
    expect(manual.status).toBe(201);
    const entry = TimeEntrySchema.parse(await manual.json());
    expect(
      TimeEntrySchema.parse(
        await (await request(`/api/v1/tasks/${t.id}/time/entries`, jwt, "POST", input)).json(),
      ).id,
    ).toBe(entry.id);
    expect(
      (
        await request(
          `/api/v1/time/entries/${entry.id}`,
          bob,
          "PATCH",
          command({ durationSeconds: 1, reason: "Чужое" }, entry.version),
        )
      ).status,
    ).toBe(404);
    const correction = command({ durationSeconds: 599, reason: "Уточнение" }, entry.version),
      changed = await request(`/api/v1/time/entries/${entry.id}`, jwt, "PATCH", correction);
    expect(changed.status).toBe(200);
    const after = TimeEntrySchema.parse(await changed.json());
    expect(after.version).toBe(2);
    expect(
      TimeEntrySchema.parse(
        await (await request(`/api/v1/time/entries/${entry.id}`, jwt, "PATCH", correction)).json(),
      ).version,
    ).toBe(2);
    expect(
      (
        await request(
          `/api/v1/time/entries/${entry.id}`,
          jwt,
          "PATCH",
          command({ durationSeconds: 100, reason: "Stale" }, entry.version),
        )
      ).status,
    ).toBe(409);
    let page = TimeEntriesSchema.parse(await (await request(`/api/v1/tasks/${t.id}/time`, jwt)).json());
    expect(page.totalSeconds).toBe(String(saved.entry!.durationSeconds + 599));
    expect(page.totalEntries).toBe(2);
    expect(
      (
        await request(
          `/api/v1/time/entries/${entry.id}`,
          jwt,
          "PATCH",
          command({ voided: true, reason: "Ошибка" }, after.version),
        )
      ).status,
    ).toBe(200);
    page = TimeEntriesSchema.parse(await (await request(`/api/v1/tasks/${t.id}/time`, jwt)).json());
    expect(page.totalSeconds).toBe(String(saved.entry!.durationSeconds));
    expect(page.entries.some((e) => e.voided)).toBe(true);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE aggregate_id=$1", [entry.id]))
        .rows[0].n,
    ).toBe(3);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("current source/author denial, invalid seconds and restricted own timer cancellation after revoke", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token(),
    eve = await token("eve");
  try {
    const t = await task(jwt, f.projectId);
    for (const seconds of [-1, 0, 1.5, 86401])
      expect(
        (
          await request(
            `/api/v1/tasks/${t.id}/time/entries`,
            jwt,
            "POST",
            command({ startedAt: "2026-10-10T10:00:00.000Z", durationSeconds: seconds }),
          )
        ).status,
      ).toBe(400);
    expect((await request(`/api/v1/tasks/${t.id}/time`, eve)).status).toBe(404);
    const input = { commandId: crypto.randomUUID() },
      started = await request(`/api/v1/tasks/${t.id}/time/start`, jwt, "POST", input);
    expect(started.status).toBe(200);
    const timer = TimeCommandResultSchema.parse(await started.json()).timer!;
    expect((await request(`/api/v1/tasks/${t.id}/time/start`, jwt, "POST", input)).status).toBe(200);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.alice,
    ]);
    expect((await request(`/api/v1/tasks/${t.id}/time/start`, jwt, "POST", input)).status).toBe(404);
    const state = ActiveTimerSchema.parse(await (await request("/api/v1/time/active", jwt)).json());
    expect(state.timer?.task).toBeNull();
    expect(JSON.stringify(state)).not.toContain(t.id);
    expect(JSON.stringify(state)).not.toContain(t.title);
    expect(
      (
        await request(
          `/api/v1/time/timers/${timer.id}/commands`,
          jwt,
          "POST",
          command({ action: "stop" }, timer.version),
        )
      ).status,
    ).toBe(404);
    const cancel = command({ action: "cancel" }, timer.version);
    expect((await request(`/api/v1/time/timers/${timer.id}/commands`, jwt, "POST", cancel)).status).toBe(200);
    expect((await request(`/api/v1/time/timers/${timer.id}/commands`, jwt, "POST", cancel)).status).toBe(200);
    expect(
      ActiveTimerSchema.parse(await (await request("/api/v1/time/active", jwt)).json()).timer,
    ).toBeNull();
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM time_entries WHERE task_id=$1", [t.id])).rows[0].n,
    ).toBe(0);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
