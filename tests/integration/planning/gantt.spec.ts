import { randomUUID } from "node:crypto";
import { test, expect, afterAll } from "vitest";
import { pool } from "@polka/db";
import { TaskCardSchema, TaskLinksSchema, GanttPageSchema, ScheduleOverviewSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, FIXTURES, command } from "../../helpers.js";
afterAll(() => pool.end());
const spec = { all: [], any: [], sort: { field: "title", direction: "asc" } };
const read = (jwt: string, pid: string, extra = {}) =>
  request(`/api/v1/projects/${pid}/gantt`, jwt, "POST", { spec, ...extra });
async function create(jwt: string, pid: string, title: string, dates = {}) {
  const r = await request("/api/v1/tasks", jwt, "POST", command({ projectId: pid, title, ...dates }));
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
test("FS projection uses canonical graph, same Task dates/versions, cycle/CID and current source ACL", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    other = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token(),
    bob = await token("bob"),
    eve = await token("eve");
  try {
    const a = await create(jwt, f.projectId, "A", { startDate: "2026-10-01", dueDate: "2026-10-05" }),
      b = await create(jwt, f.projectId, "B", { startDate: "2026-10-05", dueDate: "2026-10-08" }),
      hidden = await create(jwt, other.projectId, "SECRET-DATE", { dueDate: "2026-10-09" });
    const cid = command({ action: "add", kind: "blocks", targetId: b.id }, a.version);
    const add = await request(`/api/v1/tasks/${a.id}/links`, jwt, "POST", cid);
    expect(add.status).toBe(200);
    expect((await request(`/api/v1/tasks/${a.id}/links`, jwt, "POST", cid)).status).toBe(200);
    let result = GanttPageSchema.parse(await (await read(jwt, f.projectId)).json());
    expect(result.dependencies).toHaveLength(1);
    expect(result.dependencies[0]!.state).toBe("violated");
    expect(result.dependencies[0]!.from?.version).toBe(result.tasks.find((t) => t.id === a.id)?.version);
    expect(result.dependencies[0]!.to?.version).toBe(b.version);
    expect(
      (
        await request(
          `/api/v1/tasks/${b.id}/links`,
          jwt,
          "POST",
          command({ action: "add", kind: "blocks", targetId: a.id }, b.version),
        )
      ).status,
    ).toBe(409);
    const update = await request(
      `/api/v1/tasks/${b.id}`,
      jwt,
      "PATCH",
      command({ startDate: "2026-10-06" }, b.version),
    );
    expect(update.status).toBe(200);
    result = GanttPageSchema.parse(await (await read(jwt, f.projectId)).json());
    expect(result.dependencies[0]!.state).toBe("satisfied");
    expect(result.tasks.find((t) => t.id === b.id)?.startDate).toBe("2026-10-06");
    const links = TaskLinksSchema.parse(await (await request(`/api/v1/tasks/${a.id}/links`, jwt)).json());
    expect(
      (
        await request(
          `/api/v1/tasks/${a.id}/links`,
          jwt,
          "POST",
          command({ action: "add", kind: "blocks", targetId: hidden.id }, links.version),
        )
      ).status,
    ).toBe(200);
    const restricted = GanttPageSchema.parse(await (await read(bob, f.projectId)).json());
    expect(restricted.dependencies.find((d) => d.to === null)?.state).toBe("restricted");
    expect(JSON.stringify(restricted)).not.toContain(hidden.id);
    expect(JSON.stringify(restricted)).not.toContain("SECRET-DATE");
    expect(JSON.stringify(restricted)).not.toContain("2026-10-09");
    expect((await read(eve, f.projectId)).status).toBe(404);
    const filtered = GanttPageSchema.parse(
      await (
        await read(jwt, f.projectId, {
          spec: { ...spec, all: [{ kind: "text", field: "title", op: "eq", value: "B" }] },
        })
      ).json(),
    );
    expect(filtered.total).toBe(1);
    expect(filtered.tasks.map((t) => t.id)).toEqual([b.id]);
    expect(filtered.dependencies).toHaveLength(1);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      other.projectId,
      FIXTURES.alice,
    ]);
    const revoked = GanttPageSchema.parse(await (await read(jwt, f.projectId)).json());
    expect(revoked.dependencies.some((d) => d.to === null && d.state === "restricted")).toBe(true);
  } finally {
    await dropScratchProject(f.projectId);
    await dropScratchProject(other.projectId);
  }
});
test("milestone is a dated single point, canonical CAS/replay/history and invariant rollback", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    for (const dates of [
      { milestone: true },
      { milestone: true, startDate: "2026-10-01", dueDate: "2026-10-02" },
    ]) {
      const cid = randomUUID();
      expect(
        (
          await request("/api/v1/tasks", jwt, "POST", {
            commandId: cid,
            payload: { projectId: f.projectId, title: "Invalid", ...dates },
          })
        ).status,
      ).toBe(400);
      expect(
        (await pool.query("SELECT count(*)::int AS n FROM idempotency_records WHERE command_id=$1", [cid]))
          .rows[0].n,
      ).toBe(0);
    }
    const a = await create(jwt, f.projectId, "Launch", { milestone: true, dueDate: "2026-10-10" });
    expect(a.milestone).toBe(true);
    expect(
      (await request(`/api/v1/tasks/${a.id}`, jwt, "PATCH", command({ startDate: "2026-10-09" }, a.version)))
        .status,
    ).toBe(400);
    const input = command({ dueDate: null }, a.version),
      cleared = await request(`/api/v1/tasks/${a.id}`, jwt, "PATCH", input);
    expect(cleared.status).toBe(200);
    const b = TaskCardSchema.parse(await cleared.json());
    expect(b.milestone).toBe(false);
    expect(b.dueDate).toBeNull();
    expect(
      TaskCardSchema.parse(await (await request(`/api/v1/tasks/${a.id}`, jwt, "PATCH", input)).json())
        .version,
    ).toBe(b.version);
    expect(
      (await request(`/api/v1/tasks/${a.id}`, jwt, "PATCH", command({ milestone: false }, a.version))).status,
    ).toBe(409);
    const page = GanttPageSchema.parse(await (await read(jwt, f.projectId)).json());
    expect(page.tasks[0]?.id).toBe(a.id);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE aggregate_id=$1", [a.id])).rows[0]
        .n,
    ).toBeGreaterThan(1);
  } finally {
    await dropScratchProject(f.projectId);
  }
});

test("project overview and weekly assignments span boards, preserve filters and count a shared task once", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    bob = await token("bob"),
    eve = await token("eve");
  try {
    const kickoff = await create(jwt, f.projectId, "Старт", { milestone: true, dueDate: "2026-09-01" });
    const shared = await create(jwt, f.projectId, "Совместная сверка", {
      startDate: "2026-11-29",
      dueDate: "2026-12-02",
      assigneeIds: [FIXTURES.alice, FIXTURES.bob],
    });
    const board = await request(
      `/api/v1/projects/${f.projectId}/board-commands`,
      jwt,
      "POST",
      command({ action: "createBoard", name: "Вторая доска" }),
    );
    expect(board.status).toBe(200);
    const otherBoard = (await board.json()).boardId;
    const closure = await create(jwt, f.projectId, "Открытие", {
      boardId: otherBoard,
      milestone: true,
      dueDate: "2027-08-31",
    });
    const late = await create(jwt, f.projectId, "Следующая неделя", { dueDate: "2026-12-07" });
    const path = `/api/v1/projects/${f.projectId}/schedule-overview`;
    const overview = async (extra = {}) => {
      const response = await request(path, bob, "POST", { spec, ...extra });
      expect(response.status).toBe(200);
      return ScheduleOverviewSchema.parse(await response.json());
    };
    const year = await overview();
    expect([year.first, year.last]).toEqual(["2026-09-01", "2027-08-31"]);
    expect(year.items.map((row) => row.id).sort()).toEqual([kickoff.id, closure.id].sort());
    expect(year.items.find((row) => row.id === closure.id)?.boardId).toBe(otherBoard);
    const week = await overview({ week: "2026-11-30" });
    expect(week.items.map((row) => row.id)).toEqual([shared.id]);
    expect(week.items[0]?.assignees.map((person) => person.id).sort()).toEqual(
      [FIXTURES.alice, FIXTURES.bob].sort(),
    );
    const filtered = await overview({
      spec: { ...spec, all: [{ kind: "text", field: "title", op: "eq", value: "Следующая неделя" }] },
    });
    expect([filtered.first, filtered.last, filtered.items]).toEqual([late.dueDate, late.dueDate, []]);
    const drill = GanttPageSchema.parse(
      await (await read(jwt, f.projectId, { window: { from: "2026-11-30", to: "2026-12-06" } })).json(),
    );
    expect(drill.tasks.map((t) => t.id)).toEqual([shared.id]);
    expect((await request(path, eve, "POST", { spec })).status).toBe(404);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
