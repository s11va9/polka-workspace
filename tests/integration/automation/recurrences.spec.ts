import { randomUUID } from "node:crypto";
import { test, expect, afterAll } from "vitest";
import { pool } from "@polka/db";
import {
  RecurrenceSchema,
  WorkTemplateCardSchema,
  TaskCardSchema,
  RecurrenceHistorySchema,
} from "@polka/contracts";
import { claimRecurrence } from "@polka/automation-runtime";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
async function fixture(owner: "alice" | "bob" = "alice", sourceDate = "2026-10-01") {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "manager"],
    ]),
    jwt = await token(owner);
  const source = TaskCardSchema.parse(
    await (
      await request(
        "/api/v1/tasks",
        jwt,
        "POST",
        command({ projectId: f.projectId, title: "Регулярная проверка", dueDate: sourceDate }),
      )
    ).json(),
  );
  const template = WorkTemplateCardSchema.parse(
    await (
      await request(`/api/v1/projects/${f.projectId}/work-templates`, jwt, "POST", {
        commandId: randomUUID(),
        expectedSourceVersion: source.version,
        payload: { sourceTaskId: source.id, name: "Проверка" },
      })
    ).json(),
  );
  const payload = {
    name: "Проверка раз в день",
    templateId: template.id,
    payload: {
      revisionId: template.revisionId,
      projectId: f.projectId,
      boardId: source.boardId,
      dateOffsetDays: 0,
    },
    pattern: {
      startDate: "2026-10-01",
      endDate: "2026-10-03",
      frequency: "DAILY",
      time: "09:00",
      timeZone: "UTC",
      count: 3,
    },
  };
  const cid = randomUUID(),
    response = await request(`/api/v1/projects/${f.projectId}/recurrences`, jwt, "POST", {
      commandId: cid,
      payload,
    });
  expect(response.status).toBe(200);
  const schedule = RecurrenceSchema.parse(await response.json());
  return { ...f, jwt, source, template, schedule, payload, cid };
}
async function execute(
  claim: NonNullable<Awaited<ReturnType<typeof claimRecurrence>>>,
  tokenValue = claim.token,
) {
  return request(`/internal/automation/occurrences/${claim.occurrenceId}/execute`, tokenValue, "POST", {});
}
test("pinned template, concurrent claim/execution, lost-response replay and stable unique occurrence", async () => {
  const f = await fixture();
  try {
    expect(
      (
        await request(`/api/v1/projects/${f.projectId}/recurrences`, f.jwt, "POST", {
          commandId: f.cid,
          payload: f.payload,
        })
      ).status,
    ).toBe(200);
    await request(
      `/api/v1/tasks/${f.source.id}`,
      f.jwt,
      "PATCH",
      command({ title: "Изменённый источник" }, f.source.version),
    );
    await request(
      `/api/v1/work-templates/${f.template.id}`,
      f.jwt,
      "PATCH",
      command({ refresh: true }, f.template.version),
    );
    const claims = await Promise.all([claimFor(f.schedule.id), claimFor(f.schedule.id)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const c = claims.find(Boolean)!;
    expect((await execute(c, "x".repeat(43))).status).toBe(401);
    const results = await Promise.all([execute(c), execute(c)]);
    expect(results.map((x) => x.status)).toEqual([200, 200]);
    const one = await results[0]!.json();
    expect(await results[1]!.json()).toEqual(one);
    expect((await execute(c)).status).toBe(200);
    expect(
      (await pool.query("SELECT title,due_date::text FROM tasks WHERE id=$1", [one.result.rootTaskIds[0]]))
        .rows[0],
    ).toEqual({ title: "Регулярная проверка", due_date: "2026-10-01" });
    const second = (await claimFor(f.schedule.id))!;
    await execute(second);
    const third = (await claimFor(f.schedule.id))!;
    await execute(third);
    expect(await claimFor(f.schedule.id)).toBeNull();
    expect(
      (await pool.query("SELECT state,next_at FROM recurrence_schedules WHERE id=$1", [f.schedule.id]))
        .rows[0],
    ).toEqual({ state: "completed", next_at: null });
    const history = RecurrenceHistorySchema.parse(
      await (await request(`/api/v1/recurrences/${f.schedule.id}/history`, f.jwt)).json(),
    );
    expect(history.runs).toHaveLength(3);
    expect(new Set(history.runs.flatMap((x) => x.result!.taskIds)).size).toBe(3);
    expect(
      (
        await pool.query(
          "SELECT due_date::text AS date FROM tasks WHERE id=ANY($1::uuid[]) ORDER BY due_date",
          [history.runs.flatMap((x) => x.result!.taskIds)],
        )
      ).rows.map((x) => x.date),
    ).toEqual(["2026-10-01", "2026-10-02", "2026-10-03"]);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("expired claim takeover rejects stale capability; pause/CAS/manager cannot rewrite owner delegation", async () => {
  const f = await fixture("bob"),
    admin = await token();
  try {
    const old = (await claimFor(f.schedule.id))!;
    await pool.query(
      "UPDATE recurrence_occurrences SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",
      [old.occurrenceId],
    );
    const next = (await claimFor(f.schedule.id))!;
    expect(next.occurrenceId).toBe(old.occurrenceId);
    expect(next.generation).toBe(old.generation + 1);
    expect((await execute(old)).status).toBe(401);
    expect(
      (
        await request(
          `/api/v1/recurrences/${f.schedule.id}`,
          admin,
          "PATCH",
          command({ action: "configure", config: f.payload }, 1),
        )
      ).status,
    ).toBe(403);
    const paused = await request(
      `/api/v1/recurrences/${f.schedule.id}`,
      admin,
      "PATCH",
      command({ action: "pause" }, 1),
    );
    expect(paused.status).toBe(200);
    expect((await execute(next)).status).toBe(401);
    expect(
      (
        await request(
          `/api/v1/recurrences/${f.schedule.id}`,
          f.jwt,
          "PATCH",
          command({ action: "resume" }, 1),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await request(
          `/api/v1/recurrences/${f.schedule.id}`,
          admin,
          "PATCH",
          command({ action: "resume" }, 2),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await request(
          `/api/v1/recurrences/${f.schedule.id}`,
          f.jwt,
          "PATCH",
          command({ action: "resume" }, 2),
        )
      ).status,
    ).toBe(200);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM tasks WHERE project_id=$1", [f.projectId])).rows[0]!
        .n,
    ).toBe(1);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("current owner source/destination revocation suspends without clone, outcome/CID/audit leaks", async () => {
  const f = await fixture("bob");
  try {
    const c = (await claimFor(f.schedule.id))!;
    await pool.query(
      "UPDATE project_members SET role='member',denied=ARRAY['create']::text[] WHERE project_id=$1 AND user_id=$2",
      [f.projectId, FIXTURES.bob],
    );
    const response = await execute(c);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "suspended" });
    expect(
      (await pool.query("SELECT state,reason FROM recurrence_schedules WHERE id=$1", [f.schedule.id]))
        .rows[0],
    ).toEqual({ state: "suspended", reason: "access_changed" });
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM tasks WHERE project_id=$1", [f.projectId])).rows[0]!
        .n,
    ).toBe(1);
    expect(
      (
        await pool.query(
          "SELECT actor_type FROM audit_log WHERE object_id=$1 AND action='recurrence.suspended'",
          [f.projectId],
        )
      ).rows,
    ).toEqual([{ actor_type: "system" }]);
    expect(
      (
        await pool.query(
          "SELECT 1 FROM outbox_events WHERE event->>'aggregateId'=$1 AND (event->>'aggregateVersion')::int=2",
          [f.schedule.id],
        )
      ).rowCount,
    ).toBe(1);

    expect(
      (await pool.query("SELECT result,state FROM recurrence_occurrences WHERE id=$1", [c.occurrenceId]))
        .rows[0],
    ).toEqual({ result: null, state: "pending" });
    expect(
      (await pool.query("SELECT 1 FROM idempotency_records WHERE command_id=$1", [c.occurrenceId])).rowCount,
    ).toBe(0);
    expect(
      (
        await pool.query(
          "SELECT 1 FROM audit_events WHERE aggregate_id=$1 AND action='work_template.applied'",
          [f.template.id],
        )
      ).rowCount,
    ).toBe(0);
    await pool.query(
      "UPDATE project_members SET role='manager',denied='{}' WHERE project_id=$1 AND user_id=$2",
      [f.projectId, FIXTURES.bob],
    );
    expect(
      (
        await request(
          `/api/v1/tasks/${f.source.id}/lifecycle`,
          f.jwt,
          "POST",
          command({ action: "archive" }, f.source.version),
        )
      ).status,
    ).toBe(200);
    expect((await request(`/api/v1/recurrences/${f.schedule.id}`, f.jwt)).status).toBe(200);
    expect(
      (
        await request(
          `/api/v1/recurrences/${f.schedule.id}`,
          f.jwt,
          "PATCH",
          command({ action: "archive" }, 2),
        )
      ).status,
    ).toBe(200);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("late invalid date rolls back every cloned entity and completed outcome", async () => {
  const f = await fixture("alice", "2199-12-31");
  try {
    // First occurrence valid; second would produce an unsupported 2200 civil date.
    await execute((await claimFor(f.schedule.id))!);
    const c = (await claimFor(f.schedule.id))!,
      response = await execute(c);
    expect(await response.json()).toEqual({ status: "suspended" });
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM tasks WHERE project_id=$1", [f.projectId])).rows[0]!
        .n,
    ).toBe(2);
    expect(
      (await pool.query("SELECT result,state FROM recurrence_occurrences WHERE id=$1", [c.occurrenceId]))
        .rows[0],
    ).toEqual({ result: null, state: "pending" });
    expect(
      (await pool.query("SELECT 1 FROM idempotency_records WHERE command_id=$1", [c.occurrenceId])).rowCount,
    ).toBe(0);
  } finally {
    await dropScratchProject(f.projectId);
  }
});

async function claimFor(id: string) {
  const other = (
    await pool.query<{ id: string }>("SELECT id FROM recurrence_schedules WHERE id<>$1", [id])
  ).rows.map((x) => x.id);
  return claimRecurrence(other);
}
