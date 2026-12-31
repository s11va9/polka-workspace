import { test, expect, afterAll } from "vitest";
import { pool } from "@polka/db";
import {
  TaskCardSchema,
  FieldDefinitionSchema,
  TaskQueryPageSchema,
  BoardSnapshotSchema,
  SavedViewSchema,
  type QuerySpec,
} from "@polka/contracts";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
const spec: QuerySpec = { all: [], any: [], sort: { field: "rank", direction: "asc" } };
async function field(jwt: string, pid: string, payload: object) {
  const r = await request(`/api/v1/projects/${pid}/fields`, jwt, "POST", command(payload));
  expect(r.status).toBe(201);
  return FieldDefinitionSchema.parse(await r.json());
}
async function task(jwt: string, pid: string, fields: Record<string, string | number>, priority = "medium") {
  const r = await request(
    "/api/v1/tasks",
    jwt,
    "POST",
    command({ projectId: pid, title: "Суммы и спринты", priority }),
  );
  expect(r.status).toBe(201);
  const t = TaskCardSchema.parse(await r.json());
  const changed = await request(`/api/v1/tasks/${t.id}`, jwt, "PATCH", command({ fields }, t.version));
  expect(changed.status).toBe(200);
  return TaskCardSchema.parse(await changed.json());
}
const query = (
  jwt: string,
  pid: string,
  boardId: string,
  s: QuerySpec,
  extra: Record<string, unknown> = {},
) => request(`/api/v1/projects/${pid}/task-query`, jwt, "POST", { boardId, spec: s, limit: 1, ...extra });
test("exact numeric totals include all53 tasks beyond first page, honor same filter and archive/currentACL without float rounding", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token(),
    eve = await token("eve");
  try {
    const n = await field(jwt, f.projectId, { name: "Очки", type: "number", showOnCard: true });
    let last!: ReturnType<typeof TaskCardSchema.parse>;
    for (let i = 0; i < 53; i++)
      last = await task(jwt, f.projectId, { [n.id]: i < 43 ? 0.1 : 1e15 }, i === 0 ? "high" : "medium");
    const board = BoardSnapshotSchema.parse(
      await (await request(`/api/v1/boards/${last.boardId}`, jwt)).json(),
    );
    const col = board.columns.find((c) => c.id === last.columnId)!;
    expect(col.tasks).toHaveLength(50);
    expect(col.numberTotals).toEqual([
      { columnId: last.columnId, fieldId: n.id, name: "Очки", sum: "10000000000000004.3", values: 53 },
    ]);
    const page = TaskQueryPageSchema.parse(await (await query(jwt, f.projectId, last.boardId!, spec)).json());
    expect(page.tasks).toHaveLength(1);
    expect(page.total).toBe(53);
    expect(page.numberTotals).toEqual(col.numberTotals);
    const filtered = {
      ...spec,
      all: [{ kind: "choice" as const, field: "priority" as const, op: "in" as const, values: ["high"] }],
    };
    const part = TaskQueryPageSchema.parse(
      await (await query(jwt, f.projectId, last.boardId!, filtered)).json(),
    );
    expect(part.numberTotals?.[0]).toMatchObject({ sum: "0.1", values: 1 });
    expect((await query(eve, f.projectId, last.boardId!, spec)).status).toBe(404);
    expect(
      (
        await request(
          `/api/v1/projects/${f.projectId}/fields/${n.id}`,
          jwt,
          "PATCH",
          command({ archived: true }, n.version),
        )
      ).status,
    ).toBe(200);
    expect(
      TaskQueryPageSchema.parse(await (await query(jwt, f.projectId, last.boardId!, spec)).json())
        .numberTotals,
    ).toEqual([]);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM task_field_values WHERE field_id=$1", [n.id])).rows[0]
        .n,
    ).toBe(53);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("symbolic current sprint follows inclusive dates/timezone, saved filter survives options changes; wrong field/zone and source revoke reject", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    bob = await token("bob");
  try {
    const days = (
      await pool.query<{ utc: string; other: string }>(
        "SELECT to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC','YYYY-MM-DD')utc,to_char(CURRENT_TIMESTAMP AT TIME ZONE 'America/Adak','YYYY-MM-DD')other",
      )
    ).rows[0]!;
    const intervals = [...new Set([days.utc, days.other])];
    const s = await field(jwt, f.projectId, {
      name: "Спринт",
      type: "sprint",
      options: intervals.map((d, i) => ({ label: "Период" + i, color: "blue", startDate: d, endDate: d })),
    });
    const tasks = [];
    for (const o of s.options) tasks.push(await task(jwt, f.projectId, { [s.id]: o.id }));
    tasks.push(await task(jwt, f.projectId, { [s.id]: s.options[0]!.id }));
    const t = tasks[0]!;
    const current: QuerySpec = { ...spec, all: [{ kind: "sprint", fieldId: s.id, timeZone: "UTC" }] };
    const first = TaskQueryPageSchema.parse(
      await (await query(jwt, f.projectId, t.boardId!, current)).json(),
    );
    expect(first.total).toBe(2);
    expect(first.tasks[0]?.id).toBe(t.id);
    const other: QuerySpec = { ...spec, all: [{ kind: "sprint", fieldId: s.id, timeZone: "America/Adak" }] };
    const zone = TaskQueryPageSchema.parse(await (await query(jwt, f.projectId, t.boardId!, other)).json());
    expect(zone.total).toBe(days.utc === days.other ? 2 : 1);
    expect(zone.tasks[0]?.id).toBe(tasks[days.utc === days.other ? 0 : 1]!.id);
    const save = await request(
      `/api/v1/projects/${f.projectId}/view-commands`,
      jwt,
      "POST",
      command({
        action: "save",
        name: "Текущий",
        visibility: "personal",
        boardId: t.boardId,
        spec: current,
        layout: { mode: "board", columns: [] },
      }),
    );
    expect(save.status).toBe(200);
    const saved = (await (await request(`/api/v1/projects/${f.projectId}/views`, jwt)).json()).map(
      (v: unknown) => SavedViewSchema.parse(v),
    );
    expect(saved[0].spec).toEqual(current);
    const n = await field(jwt, f.projectId, { name: "Не спринт", type: "number" });
    expect(
      (
        await query(jwt, f.projectId, t.boardId!, {
          ...spec,
          all: [{ kind: "sprint", fieldId: n.id, timeZone: "UTC" }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await query(jwt, f.projectId, t.boardId!, {
          ...spec,
          all: [{ kind: "sprint", fieldId: s.id, timeZone: "Europe/Invalid" }],
        })
      ).status,
    ).toBe(400);
    const cursorPage = TaskQueryPageSchema.parse(
      await (await query(jwt, f.projectId, t.boardId!, current)).json(),
    );
    expect(cursorPage.nextCursor).toBeTruthy();
    const update = await request(
      `/api/v1/projects/${f.projectId}/fields/${s.id}`,
      jwt,
      "PATCH",
      command(
        {
          options: s.options.map((o) => ({
            id: o.id,
            label: o.label,
            color: o.color,
            startDate: o.startDate,
            endDate: o.endDate,
            archived: true,
          })),
        },
        s.version,
      ),
    );
    expect(update.status).toBe(200);
    expect(
      (await query(jwt, f.projectId, t.boardId!, current, { cursor: cursorPage.nextCursor })).status,
    ).toBe(409);
    const empty = TaskQueryPageSchema.parse(
      await (await query(jwt, f.projectId, t.boardId!, saved[0].spec)).json(),
    );
    expect(empty.total).toBe(0);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.bob,
    ]);
    expect((await query(bob, f.projectId, t.boardId!, current)).status).toBe(404);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
