import { afterAll, expect, test } from "vitest";
import { Pool } from "pg";
import { MilestoneReviewEntrySchema, MilestoneReviewsPageSchema, TaskCardSchema } from "@polka/contracts";
import { command, dropScratchProject, FIXTURES, request, scratchProject, token } from "../../helpers.js";

const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
afterAll(() => db.end());

test("milestone acceptance records the criterion before the result, preserves decisions, permissions and command identity", async () => {
  const project = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    db,
  );
  try {
    const [manager, member, outsider] = await Promise.all([token(), token("bob"), token("eve")]);
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          manager,
          "POST",
          command({
            projectId: project.projectId,
            title: "Контроль выдачи",
            milestone: true,
            dueDate: "2027-01-15",
          }),
        )
      ).json(),
    );
    const route = `/api/v1/tasks/${task.id}/milestone-reviews`;
    const list = async (who = manager, suffix = "") =>
      MilestoneReviewsPageSchema.parse(await (await request(route + suffix, who)).json());
    const payload = {
      decision: "pending",
      criterion: "Выданы все три контрольных заказа",
      actual: null,
      evidenceUrl: null,
    };
    const first = command(payload, 0);
    expect(await list()).toEqual({ entries: [], nextBefore: null });
    expect((await request(route, member, "POST", first)).status).toBe(403);
    expect((await request(route, outsider)).status).toBe(404);
    const post = async (input: object) => request(route, manager, "POST", input);
    const initial = await post(first);
    expect(initial.status).toBe(201);
    const v1 = MilestoneReviewEntrySchema.parse(await initial.json());
    expect(v1).toMatchObject({ ...payload, version: 1, authorId: FIXTURES.alice });
    expect(v1.authorName.length).toBeGreaterThan(0);
    expect(await (await post(first)).json()).toEqual(v1);
    expect((await post(command({ ...payload, decision: "accepted" }, 1))).status).toBe(400);
    const followup = command(
      {
        ...payload,
        decision: "changes_requested",
        actual: "Один заказ не найден",
        evidenceUrl: "https://example.test/receipt",
      },
      1,
    );
    expect((await post(followup)).status).toBe(201);
    expect(
      (await post(command({ ...payload, decision: "accepted", actual: "Три выдачи подтверждены" }, 1)))
        .status,
    ).toBe(409);
    expect(
      (await post(command({ ...payload, decision: "accepted", actual: "Три выдачи подтверждены" }, 2)))
        .status,
    ).toBe(201);
    expect((await list(member)).entries.map((row) => [row.version, row.decision])).toEqual([
      [3, "accepted"],
      [2, "changes_requested"],
      [1, "pending"],
    ]);
    expect((await list(manager, "?before=2")).entries).toEqual([v1]);
    expect((await request(route + "?before=0", manager)).status).toBe(400);
    const ordinary = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          manager,
          "POST",
          command({ projectId: project.projectId, title: "Обычная задача" }),
        )
      ).json(),
    );
    expect(
      (await request(`/api/v1/tasks/${ordinary.id}/milestone-reviews`, manager, "POST", command(payload, 0)))
        .status,
    ).toBe(400);
    await db.query("UPDATE projects SET archived_at=now() WHERE id=$1", [project.projectId]);
    expect((await post(first)).status).toBe(403);
    expect((await list()).entries).toHaveLength(3);
  } finally {
    await dropScratchProject(project.projectId, db);
  }
});
