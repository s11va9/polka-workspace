import { randomUUID } from "node:crypto";
import { test, expect, afterAll } from "vitest";
import { pool } from "@polka/db";
import { TaskCardSchema, TaskQueryPageSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
const spec = { all: [], any: [], sort: { field: "dueDate", direction: "asc" } };
const dates = (jwt: string, projectId: string, from: string, to: string, extra = {}) =>
  request(`/api/v1/projects/${projectId}/calendar`, jwt, "POST", { from, to, spec, ...extra });
test("all-day ranges, inclusive overlap, null clearing, CAS/CID and task history", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    bob = await token("bob"),
    eve = await token("eve");
  try {
    const create = {
      commandId: randomUUID(),
      payload: { projectId: f.projectId, title: "Диапазон", startDate: "2026-10-05", dueDate: "2026-10-12" },
    };
    const r = await request("/api/v1/tasks", jwt, "POST", create);
    expect(r.status).toBe(201);
    const task = TaskCardSchema.parse(await r.json());
    expect(task.startDate).toBe("2026-10-05");
    expect(TaskCardSchema.parse(await (await request("/api/v1/tasks", jwt, "POST", create)).json()).id).toBe(
      task.id,
    );
    const read = await dates(bob, f.projectId, "2026-10-10", "2026-10-10");
    expect(read.status).toBe(200);
    expect(TaskQueryPageSchema.parse(await read.json()).tasks.map((t) => t.id)).toEqual([task.id]);
    expect(
      TaskQueryPageSchema.parse(await (await dates(jwt, f.projectId, "2026-10-12", "2026-10-12")).json())
        .total,
    ).toBe(1);
    expect(
      TaskQueryPageSchema.parse(await (await dates(jwt, f.projectId, "2026-10-13", "2026-10-13")).json())
        .total,
    ).toBe(0);
    expect((await dates(eve, f.projectId, "2026-10-10", "2026-10-10")).status).toBe(404);
    const change = {
      commandId: randomUUID(),
      expectedVersion: task.version,
      payload: { startDate: "2026-10-08", dueDate: "2026-10-15" },
    };
    const changed = await request("/api/v1/tasks/" + task.id, jwt, "PATCH", change);
    expect(changed.status).toBe(200);
    const after = TaskCardSchema.parse(await changed.json());
    expect(after.startDate).toBe("2026-10-08");
    expect(
      TaskCardSchema.parse(await (await request("/api/v1/tasks/" + task.id, jwt, "PATCH", change)).json())
        .version,
    ).toBe(after.version);
    expect(
      (await request("/api/v1/tasks/" + task.id, jwt, "PATCH", { ...change, commandId: randomUUID() }))
        .status,
    ).toBe(409);
    expect(
      (
        await request("/api/v1/tasks/" + task.id, jwt, "PATCH", {
          commandId: randomUUID(),
          expectedVersion: after.version,
          payload: { dueDate: "2026-10-01" },
        })
      ).status,
    ).toBe(400);
    const cleared = await request("/api/v1/tasks/" + task.id, jwt, "PATCH", {
      commandId: randomUUID(),
      expectedVersion: after.version,
      payload: { dueDate: null },
    });
    expect(cleared.status).toBe(200);
    expect(TaskCardSchema.parse(await cleared.json()).startDate).toBeNull();
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE aggregate_id=$1", [task.id]))
        .rows[0].n,
    ).toBeGreaterThan(1);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("single-day/year/leap boundaries, invalid range rollback and current board/actor cursor bounds", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    for (const date of ["2000-01-01", "2024-02-29", "2199-12-31"]) {
      const r = await request("/api/v1/tasks", jwt, "POST", {
        commandId: randomUUID(),
        payload: { projectId: f.projectId, title: date, dueDate: date },
      });
      expect(r.status).toBe(201);
      const page = await dates(jwt, f.projectId, date, date);
      expect(page.status).toBe(200);
      expect(TaskQueryPageSchema.parse(await page.json()).tasks.map((t) => t.title)).toEqual([date]);
    }
    for (const payload of [
      { startDate: "2026-10-10" },
      { startDate: "2026-10-10", dueDate: "2026-10-01" },
      { startDate: "2026-02-30", dueDate: "2026-03-01" },
    ]) {
      const commandId = randomUUID(),
        r = await request("/api/v1/tasks", jwt, "POST", {
          commandId,
          payload: { projectId: f.projectId, title: "Ошибка", ...payload },
        });
      expect(r.status).toBe(400);
      expect(
        (
          await pool.query("SELECT count(*)::int AS n FROM idempotency_records WHERE command_id=$1", [
            commandId,
          ])
        ).rows[0].n,
      ).toBe(0);
    }
    expect((await dates(jwt, f.projectId, "2026-12-01", "2026-01-01")).status).toBe(400);
    expect((await dates(jwt, f.projectId, "2026-01-01", "2026-12-31")).status).toBe(400);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.alice,
    ]);
    expect((await dates(jwt, f.projectId, "2024-02-29", "2024-02-29")).status).toBe(404);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
