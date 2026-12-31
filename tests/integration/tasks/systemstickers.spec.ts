import { test, expect, afterAll } from "vitest";
import { pool } from "@polka/db";
import { TaskCardSchema, TaskClocksSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
async function create(jwt: string, id: string) {
  const r = await request("/api/v1/tasks", jwt, "POST", command({ projectId: id, title: "Общие таймеры" }));
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
const clocks = (id: string, jwt: string) =>
  request(`/api/v1/tasks/${id}/clocks`, jwt).then(async (r) => {
    expect(r.status).toBe(200);
    return TaskClocksSchema.parse(await r.json()).clocks;
  });
const change = (
  id: string,
  jwt: string,
  kind: "stopwatch" | "countdown",
  action: "start" | "pause" | "reset" | "remove",
  version: number,
  seconds?: number,
) =>
  request(`/api/v1/tasks/${id}/clocks/commands`, jwt, "POST", {
    commandId: crypto.randomUUID(),
    expectedVersion: version,
    payload: { kind, action, ...(seconds !== undefined ? { durationSeconds: seconds } : {}) },
  });
test("shared stopwatch: concurrent start/CAS/CID, canonical history/version, membership and guest gates", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    bob = await token("bob"),
    eve = await token("eve");
  try {
    const t = await create(jwt, f.projectId),
      a = {
        commandId: crypto.randomUUID(),
        expectedVersion: 0,
        payload: { kind: "stopwatch", action: "start" },
      };
    const b = { ...a, commandId: crypto.randomUUID() };
    const rs = await Promise.all([
      request(`/api/v1/tasks/${t.id}/clocks/commands`, jwt, "POST", a),
      request(`/api/v1/tasks/${t.id}/clocks/commands`, jwt, "POST", b),
    ]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = rs[0]!.status === 200 ? a : b;
    if (winner)
      expect((await request(`/api/v1/tasks/${t.id}/clocks/commands`, jwt, "POST", winner)).status).toBe(200);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM task_clocks WHERE task_id=$1", [t.id])).rows[0].n,
    ).toBe(1);
    expect(
      (await request(`/api/v1/tasks/${t.id}`, jwt, "PATCH", command({ title: "stale draft" }, t.version)))
        .status,
    ).toBe(409);
    const first = (await clocks(t.id, bob))[0]!;
    expect(first).toMatchObject({ version: 1, state: "running" });
    await pool.query("UPDATE task_clocks SET started_at=started_at-interval '37 seconds' WHERE task_id=$1", [
      t.id,
    ]);
    expect((await clocks(t.id, bob))[0]!.elapsedMs).toBeGreaterThanOrEqual(37000);
    expect((await change(t.id, bob, "stopwatch", "pause", 1)).status).toBe(200);
    const paused = (await clocks(t.id, jwt))[0]!;
    expect(paused.state).toBe("paused");
    await new Promise((r) => setTimeout(r, 30));
    expect((await clocks(t.id, jwt))[0]!.elapsedMs).toBe(paused.elapsedMs);
    expect((await request(`/api/v1/tasks/${t.id}/clocks`, eve)).status).toBe(404);
    expect((await change(t.id, eve, "stopwatch", "start", paused.version)).status).toBe(404);
    await pool.query("UPDATE project_members SET role='guest' WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.bob,
    ]);
    expect((await request(`/api/v1/tasks/${t.id}/clocks`, bob)).status).toBe(404);
    expect((await change(t.id, bob, "stopwatch", "start", paused.version)).status).toBe(404);
    await pool.query(
      "UPDATE project_members SET role='member',denied=ARRAY['edit_fields']::text[] WHERE project_id=$1 AND user_id=$2",
      [f.projectId, FIXTURES.bob],
    );
    expect((await clocks(t.id, bob))[0]!.elapsedMs).toBe(paused.elapsedMs);
    expect((await change(t.id, bob, "stopwatch", "start", paused.version)).status).toBe(403);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM time_entries WHERE task_id=$1", [t.id])).rows[0].n,
    ).toBe(0);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("real countdown expiry, reset/remove/re-add tombstone prevents stale CAS and replay after revoke", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    bob = await token("bob");
  try {
    const t = await create(jwt, f.projectId);
    expect((await change(t.id, jwt, "countdown", "start", 0)).status).toBe(400);
    const c = {
      commandId: crypto.randomUUID(),
      expectedVersion: 0,
      payload: { kind: "countdown", action: "start", durationSeconds: 1 },
    };
    expect((await request(`/api/v1/tasks/${t.id}/clocks/commands`, bob, "POST", c)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 1100));
    expect((await clocks(t.id, jwt))[0]).toMatchObject({ state: "expired", remainingMs: 0, elapsedMs: 1000 });
    expect((await change(t.id, jwt, "countdown", "start", 1)).status).toBe(409);
    expect((await change(t.id, jwt, "countdown", "reset", 1, 120)).status).toBe(200);
    expect((await clocks(t.id, jwt))[0]).toMatchObject({ state: "paused", version: 2, remainingMs: 120000 });
    expect((await change(t.id, jwt, "countdown", "remove", 2)).status).toBe(200);
    expect((await change(t.id, jwt, "countdown", "start", 0, 60)).status).toBe(409);
    expect((await change(t.id, jwt, "countdown", "start", 3, 60)).status).toBe(200);
    expect((await clocks(t.id, jwt))[0]).toMatchObject({ version: 4, state: "running" });
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.bob,
    ]);
    expect((await request(`/api/v1/tasks/${t.id}/clocks/commands`, bob, "POST", c)).status).toBe(404);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM task_clocks WHERE task_id=$1", [t.id])).rows[0].n,
    ).toBe(1);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("canonical close stops both clocks atomically; reopening never silently resumes them; snapshot uses same shared values", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    const t = await create(jwt, f.projectId);
    expect((await change(t.id, jwt, "stopwatch", "start", 0)).status).toBe(200);
    expect((await change(t.id, jwt, "countdown", "start", 0, 60)).status).toBe(200);
    await pool.query("UPDATE task_clocks SET started_at=started_at-interval '5 seconds' WHERE task_id=$1", [
      t.id,
    ]);
    const current = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${t.id}`, jwt)).json());
    const closed = await request(
      `/api/v1/tasks/${t.id}`,
      jwt,
      "PATCH",
      command({ status: "done" }, current.version),
    );
    expect(closed.status).toBe(200);
    const card = TaskCardSchema.parse(await closed.json());
    expect(card.clocks).toHaveLength(2);
    expect(card.clocks!.every((x) => x.state === "paused" && x.elapsedMs >= 5000 && x.version === 2)).toBe(
      true,
    );
    expect((await change(t.id, jwt, "stopwatch", "start", 2)).status).toBe(409);
    expect(
      (await request(`/api/v1/tasks/${t.id}`, jwt, "PATCH", command({ status: "todo" }, card.version)))
        .status,
    ).toBe(200);
    expect((await clocks(t.id, jwt)).every((x) => x.state === "paused" && x.version === 2)).toBe(true);
    expect((await change(t.id, jwt, "stopwatch", "start", 2)).status).toBe(200);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
