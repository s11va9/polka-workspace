import { afterAll, expect, test } from "vitest";
import { pool } from "@polka/db";
import {
  BoardSnapshotSchema,
  BoardPageSchema,
  ProjectSummarySchema,
  TaskQueryPageSchema,
  z,
} from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());

test("focus a deep board card with both cursor directions, filter dates before paging and aggregate only readable tasks", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]]);
  const [a, b] = await Promise.all([token(), token("bob")]);
  try {
    await pool.query(
      `INSERT INTO tasks (id,organization_id,project_id,title,created_by,start_date,due_date)
       SELECT gen_random_uuid(),$1,$2,'Задача '||n,$3,DATE '2027-01-02',DATE '2027-01-31'
       FROM generate_series(1,151) n`,
      [FIXTURES.organization, p.projectId, FIXTURES.alice],
    );
    const tasks = await pool.query<{ id: string; board_id: string; column_id: string }>(
      "SELECT id,board_id,column_id FROM tasks WHERE project_id=$1 ORDER BY board_rank,id",
      [p.projectId],
    );
    const target = tasks.rows[99]!;
    const path = "/api/v1/boards/" + target.board_id;
    const jump = path + "?focus=" + target.id;
    expect((await request(jump, b)).status).toBe(404);
    const board = BoardSnapshotSchema.parse(await (await request(jump, a)).json());
    const col = board.columns.find((c) => c.id === target.column_id)!;
    expect(col.tasks.map((t) => t.id)).toEqual(tasks.rows.slice(94, 144).map((t) => t.id));
    expect(col.previousCursor).toBe(col.tasks[0]!.id);
    const next = path + "/columns/" + col.id + "/tasks?version=" + board.board.version;
    const prev = BoardPageSchema.parse(
      await (await request(next + "&before=" + col.previousCursor, a)).json(),
    );
    expect(prev.tasks.map((t) => t.id)).toEqual(tasks.rows.slice(44, 94).map((t) => t.id));
    const first = BoardPageSchema.parse(
      await (await request(next + "&before=" + prev.previousCursor, a)).json(),
    );
    expect(first.tasks).toHaveLength(44);
    expect(first.previousCursor).toBeUndefined();
    const last = BoardPageSchema.parse(await (await request(next + "&cursor=" + col.nextCursor, a)).json());
    expect(last.tasks.map((t) => t.id)).toEqual(tasks.rows.slice(144).map((t) => t.id));
    const summary = async (jwt: string) =>
      z
        .array(ProjectSummarySchema)
        .parse(await (await request("/api/v1/shelf/summaries", jwt)).json())
        .find((s) => s.projectId === p.projectId);
    expect(await summary(b)).toBeUndefined();
    expect(await summary(a)).toMatchObject({
      total: 151,
      completed: 0,
      inProgress: 0,
      undated: 0,
      firstStart: "2027-01-02",
      lastDue: "2027-01-31",
      firstOpenDue: "2027-01-31",
    });
    const dates = async (date: string, display: string) =>
      TaskQueryPageSchema.parse(
        await (
          await request("/api/v1/projects/" + p.projectId + "/calendar", a, "POST", {
            display,
            from: date,
            to: date,
            limit: 10,
            spec: { all: [], any: [], sort: { field: "rank", direction: "asc" } },
          })
        ).json(),
      );
    expect((await dates("2027-01-02", "deadlines")).total).toBe(0);
    expect((await dates("2027-01-02", "bounds")).total).toBe(151);
    expect((await dates("2027-01-23", "bounds")).total).toBe(0);
    expect((await dates("2027-01-23", "span")).total).toBe(151);
    expect((await dates("2027-01-31", "deadlines")).tasks).toHaveLength(10);
  } finally {
    await dropScratchProject(p.projectId);
  }
});
