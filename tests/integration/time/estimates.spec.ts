import { test, expect, afterAll } from "vitest";
import { pool } from "@polka/db";
import { TaskCardSchema, EstimateSchema, TimeReportSchema, TimeEntrySchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
async function task(jwt: string, projectId: string, title = "План и факт") {
  return TaskCardSchema.parse(
    await (await request("/api/v1/tasks", jwt, "POST", command({ projectId, title }))).json(),
  );
}
const period = { fromDate: "2026-03-08", toDate: "2026-03-08", timezone: "America/New_York" };
test("independent null/zero estimate CAS, concurrent first write, CID replay and current source denial", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member", { denied: ["edit_fields"] }],
    ]),
    jwt = await token(),
    bob = await token("bob"),
    eve = await token("eve");
  try {
    const t = await task(jwt, f.projectId),
      url = `/api/v1/tasks/${t.id}/estimate`;
    expect(EstimateSchema.parse(await (await request(url, jwt)).json())).toEqual({
      taskId: t.id,
      estimateSeconds: null,
      version: 0,
    });
    const first = command({ estimateSeconds: 0 }, 0),
      second = command({ estimateSeconds: 10 }, 0),
      responses = await Promise.all([request(url, jwt, "PATCH", first), request(url, jwt, "PATCH", second)]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = responses[0]!.status === 200 ? first : second;
    expect(EstimateSchema.parse(await (await request(url, jwt, "PATCH", winner)).json()).version).toBe(1);
    const zero = EstimateSchema.parse(
      await (await request(url, jwt, "PATCH", command({ estimateSeconds: 0 }, 1))).json(),
    );
    expect(zero.estimateSeconds).toBe(0);
    const clear = command({ estimateSeconds: null }, zero.version),
      cleared = EstimateSchema.parse(await (await request(url, jwt, "PATCH", clear)).json());
    expect(cleared.version).toBe(3);
    expect((await request(url, jwt, "PATCH", command({ estimateSeconds: 30 }, 0))).status).toBe(409);
    expect((await request(url, bob, "PATCH", command({ estimateSeconds: 1 }, cleared.version))).status).toBe(
      403,
    );
    expect((await request(url, eve)).status).toBe(404);
    expect(TaskCardSchema.parse(await (await request(`/api/v1/tasks/${t.id}`, jwt)).json()).version).toBe(
      t.version,
    );
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM time_entries WHERE task_id=$1", [t.id])).rows[0].n,
    ).toBe(0);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM audit_events WHERE aggregate_id=$1 AND action='time.estimate.changed'",
          [t.id],
        )
      ).rows[0].n,
    ).toBe(3);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.alice,
    ]);
    expect((await request(url, jwt, "PATCH", clear)).status).toBe(404);
    expect((await request(`/api/v1/projects/${f.projectId}/time-report`, jwt, "POST", period)).status).toBe(
      404,
    );
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("real PostgreSQL civil boundaries23/25h, exact clipping, correction/void and source ACL before all aggregates", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    bob = await token("bob"),
    eve = await token("eve");
  try {
    const t = await task(jwt, f.projectId, "Переход суток"),
      other = await task(jwt, f.projectId, "Без оценки");
    await request(`/api/v1/tasks/${t.id}/estimate`, jwt, "PATCH", command({ estimateSeconds: 90000 }, 0));
    const add = async (j: string, start: string, seconds: number) => {
      const v = await request(
        `/api/v1/tasks/${t.id}/time/entries`,
        j,
        "POST",
        command({ startedAt: start, durationSeconds: seconds }),
      );
      expect(v.status).toBe(201);
      return TimeEntrySchema.parse(await v.json());
    };
    const spring = await add(jwt, "2026-03-08T05:00:00Z", 86400);
    await add(jwt, "2025-11-02T04:00:00Z", 86400);
    await add(bob, "2025-11-03T04:00:00Z", 3600);
    const report = async (v: object = period) => {
      const res = await request(`/api/v1/projects/${f.projectId}/time-report`, jwt, "POST", v);
      expect(res.status).toBe(200);
      return TimeReportSchema.parse(await res.json());
    };
    let data = await report();
    expect(data.actualSeconds).toBe("82800");
    expect(data.fromInstant).toBe("2026-03-08T05:00:00Z");
    expect(data.toInstant).toBe("2026-03-09T04:00:00Z");
    expect(data.entries[0]!.actualSeconds).toBe("82800");
    expect(data.projectEstimateSeconds).toBe("90000");
    expect(data.missingEstimateCount).toBe(1);
    const missing = await report({ ...period, rows: "missing" });
    expect(missing.taskCount).toBe(data.missingEstimateCount);
    expect(missing.tasks.map((t) => t.task.id)).toEqual([other.id]);
    expect(missing.actualSeconds).toBe(data.actualSeconds);
    expect(missing.tasks[0]?.estimateSeconds).toBeNull();
    expect((await report({ ...period, fromDate: "2026-03-09", toDate: "2026-03-09" })).actualSeconds).toBe(
      "3600",
    );
    const fall = { ...period, fromDate: "2025-11-02", toDate: "2025-11-02" };
    data = await report(fall);
    expect(data.actualSeconds).toBe("90000");
    expect(data.authors).toHaveLength(2);
    const allAuthors = data.authorChoices;
    expect(allAuthors.map((a) => a.id).sort()).toEqual([FIXTURES.alice, FIXTURES.bob].sort());
    expect(allAuthors.every((a) => a.name.trim().length > 0)).toBe(true);
    expect(data.entryCount).toBe(2);
    data = await report({ ...fall, authorId: FIXTURES.bob });
    expect(data.actualSeconds).toBe("3600");
    expect(data.projectEstimateSeconds).toBe("90000");
    expect(data.authors.map((a) => a.id)).toEqual([FIXTURES.bob]);
    expect(data.authorChoices).toEqual(allAuthors);
    const emptyFact = await report({
      ...period,
      fromDate: "2026-03-10",
      toDate: "2026-03-10",
      rows: "actual",
    });
    expect(emptyFact.tasks).toEqual([]);
    const estimateOnly = await report({
      ...period,
      fromDate: "2026-03-10",
      toDate: "2026-03-10",
      rows: "all",
    });
    expect(estimateOnly.tasks.map((row) => row.task.id)).toEqual([t.id]);
    expect(estimateOnly.projectEstimateSeconds).toBe(emptyFact.projectEstimateSeconds);
    data = await report({ ...fall, authorId: FIXTURES.eve });
    expect(data.actualSeconds).toBe("0");
    expect(data.authors).toEqual([]);
    expect(data.entries).toEqual([]);
    // A real skipped civil date must not leak a spanning entry's metadata or count.
    await add(jwt, "2011-12-30T09:00:00Z", 7200);
    data = await report({
      ...period,
      fromDate: "2011-12-30",
      toDate: "2011-12-30",
      timezone: "Pacific/Apia",
    });
    expect(data.emptyCivilInterval).toBe(true);
    expect(data.actualSeconds).toBe("0");
    expect(data.entries).toEqual([]);
    const corrected = TimeEntrySchema.parse(
      await (
        await request(
          `/api/v1/time/entries/${spring.id}`,
          jwt,
          "PATCH",
          command({ durationSeconds: 73, reason: "Уточнение" }, spring.version),
        )
      ).json(),
    );
    expect((await report()).actualSeconds).toBe("73");
    await request(
      `/api/v1/time/entries/${spring.id}`,
      jwt,
      "PATCH",
      command({ voided: true, reason: "Ошибочная запись" }, corrected.version),
    );
    expect((await report()).actualSeconds).toBe("0");
    expect((await request(`/api/v1/projects/${f.projectId}/time-report`, eve, "POST", fall)).status).toBe(
      404,
    );
    expect(
      (
        await request(`/api/v1/projects/${f.projectId}/time-report`, jwt, "POST", {
          ...fall,
          timezone: "Mars/Olympus",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(`/api/v1/projects/${f.projectId}/time-report`, jwt, "POST", {
          ...fall,
          fromDate: "2024-01-01",
        })
      ).status,
    ).toBe(400);
    // Archive preserves historical read semantics. A soft-deleted source disappears before sums/counts.
    await pool.query(
      `INSERT INTO time_entries(id,organization_id,project_id,task_id,author_id,started_at,ended_at,duration_seconds)
     SELECT gen_random_uuid(),$1,$2,$3,$4,'2025-11-02T04:00:00Z'::timestamptz,'2025-11-02T04:00:01Z'::timestamptz,1 FROM generate_series(1,101)`,
      [FIXTURES.organization, f.projectId, t.id, FIXTURES.alice],
    );
    data = await report(fall);
    expect(data.actualSeconds).toBe("90101");
    expect(data.entryCount).toBe(103);
    expect(data.entries).toHaveLength(100);
    expect(data.truncated).toBe(true);
    const tail = await report({ ...fall, pages: { entries: 2 } });
    expect(tail.entries).toHaveLength(3);
    expect(tail.actualSeconds).toBe(data.actualSeconds);
    expect(tail.tasks).toEqual(data.tasks);
    expect(tail.authors).toEqual(data.authors);
    expect(new Set([...data.entries, ...tail.entries].map((entry) => entry.id)).size).toBe(103);
    expect(
      (
        await request(
          `/api/v1/tasks/${t.id}/lifecycle`,
          jwt,
          "POST",
          command({ action: "archive" }, t.version),
        )
      ).status,
    ).toBe(200);
    expect((await report(fall)).actualSeconds).toBe("90101");
    const archived = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${t.id}`, jwt)).json());
    expect(
      (
        await request(
          `/api/v1/tasks/${t.id}/lifecycle`,
          jwt,
          "POST",
          command({ action: "trash" }, archived.version),
        )
      ).status,
    ).toBe(200);
    data = await report(fall);
    expect(data.actualSeconds).toBe("0");
    expect(data.projectEstimateSeconds).toBe("0");
    expect(data.projectTaskCount).toBe(1);
    expect(data.tasks).toEqual([]);
    expect(data.entries).toEqual([]);
    expect(JSON.stringify(data)).not.toContain(t.title);
    expect((await request(`/api/v1/tasks/${other.id}/estimate`, eve)).status).toBe(404);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
