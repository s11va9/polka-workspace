import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { TaskCardSchema, TaskSchema, z, type TaskCard } from "@polka/contracts";
import { request, token, FIXTURES, scratchProject, dropScratchProject, command } from "../../helpers.js";
afterAll(() => pool.end());
// F-009: the task card — stable key, owning project, title, rich description, type, priority,
// assignees, followers, due date and version — against real PostgreSQL and Keycloak.
const description = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Что сделать" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Сверить ", marks: [{ type: "bold" }] },
        {
          type: "text",
          text: "макет",
          marks: [{ type: "link", attrs: { href: "https://polka.test/mock" } }],
        },
      ],
    },
  ],
};
const card = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBeLessThan(300);
  return TaskCardSchema.parse(await response.json());
};
const create = (jwt: string, projectId: string, fields: object = {}) =>
  request("/api/v1/tasks", jwt, "POST", command({ projectId, title: "Карточка " + randomUUID(), ...fields }));
const patch = (jwt: string, task: Pick<TaskCard, "id" | "version">, fields: object) =>
  request("/api/v1/tasks/" + task.id, jwt, "PATCH", command(fields, task.version));
const follow = (jwt: string, taskId: string, userId: string, following = true) =>
  request(`/api/v1/tasks/${taskId}/followers`, jwt, "POST", command({ userId, following }));
const ids = (people: { id: string }[]) => people.map((p) => p.id).sort();
const number = (key: string) => Number(key.split("-")[1]);
it("creates a full card with a stable key, opens it by key or UUID and lists it without the description", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  try {
    const [alice, bob] = await Promise.all([token("alice"), token("bob")]);
    const created = await card(
      await create(alice, scratch.projectId, {
        description,
        type: "bug",
        priority: "high",
        dueDate: "2026-10-20",
        assigneeIds: [FIXTURES.bob],
      }),
    );
    expect(created).toMatchObject({
      projectId: scratch.projectId,
      type: "bug",
      priority: "high",
      status: "todo",
      dueDate: "2026-10-20",
      description,
      createdBy: FIXTURES.alice,
      version: 1,
      assignees: [{ id: FIXTURES.bob, name: "Борис", active: true }],
    });
    expect(created.key).toMatch(/^PLK-[1-9][0-9]*$/);
    // The author and the assignees follow the task from the start.
    expect(ids(created.followers)).toEqual([FIXTURES.alice, FIXTURES.bob].sort());
    expect(await card(await request("/api/v1/tasks/" + created.key, bob))).toEqual(created);
    expect(await card(await request("/api/v1/tasks/" + created.id, bob))).toEqual(created);
    const list = z
      .array(TaskSchema)
      .parse(await (await request("/api/v1/tasks?projectId=" + scratch.projectId, bob)).json());
    // The list carries stickers (F-011) instead of every field value.
    const { description: _d, followers: _f, createdBy: _c, fields: _v, ...summary } = created;
    expect(list).toEqual([{ ...summary, stickers: [] }]);
    // Defaults, and the next number of the organization.
    const plain = await card(await create(alice, scratch.projectId));
    expect(plain).toMatchObject({
      type: "task",
      priority: "none",
      dueDate: null,
      description: null,
      assignees: [],
    });
    expect(number(plain.key)).toBe(number(created.key) + 1);
    expect((await request("/api/v1/tasks/PLK-999999999", alice)).status).toBe(404);
    expect((await request("/api/v1/tasks/plk-1", alice)).status).toBe(400);
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
it("numbers concurrent tasks of different projects without gaps or duplicates", async () => {
  const [one, two] = await Promise.all([
    scratchProject([[FIXTURES.alice, "manager"]]),
    scratchProject([[FIXTURES.alice, "manager"]]),
  ]);
  try {
    const alice = await token("alice");
    const created = await Promise.all(
      Array.from({ length: 10 }, (_, i) => create(alice, i % 2 ? one.projectId : two.projectId).then(card)),
    );
    const numbers = created.map((t) => number(t.key)).sort((a, b) => a - b);
    expect(new Set(numbers).size).toBe(10);
    expect(numbers.at(-1)! - numbers[0]!).toBe(9);
  } finally {
    await dropScratchProject(one.projectId);
    await dropScratchProject(two.projectId);
  }
});
it("lets one of two simultaneous due date changes win and keeps both versions in the history", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  try {
    const [alice, bob] = await Promise.all([token("alice"), token("bob")]);
    const task = await card(await create(alice, scratch.projectId, { dueDate: "2026-10-20" }));
    const dates = { alice: "2026-10-21", bob: "2026-10-27" };
    const results = await Promise.all([
      patch(alice, task, { dueDate: dates.alice }),
      patch(bob, task, { dueDate: dates.bob }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results[0]!.status === 200 ? "alice" : "bob";
    const loser = winner === "alice" ? "bob" : "alice";
    const conflict = (await results[winner === "alice" ? 1 : 0]!.json()) as { code: string };
    expect(conflict.code).toBe("conflict");
    const current = await card(await request("/api/v1/tasks/" + task.id, alice));
    expect(current).toMatchObject({ dueDate: dates[winner], version: 2 });
    // The other person sees the new date and decides again on the current version.
    const retried = await card(
      await patch(loser === "alice" ? alice : bob, current, { dueDate: dates[loser] }),
    );
    expect(retried).toMatchObject({ dueDate: dates[loser], version: 3 });
    const history = await pool.query<{ before: string | null; after: string }>(
      "SELECT before_data->>'dueDate' AS before,after_data->>'dueDate' AS after FROM audit_events WHERE aggregate_id=$1 ORDER BY created_at",
      [task.id],
    );
    expect(history.rows).toEqual([
      { before: null, after: "2026-10-20" },
      { before: "2026-10-20", after: dates[winner] },
      { before: dates[winner], after: dates[loser] },
    ]);
    // Clearing the date is a change like any other.
    expect(await card(await patch(alice, retried, { dueDate: null }))).toMatchObject({
      dueDate: null,
      version: 4,
    });
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
it("assigns only project members and keeps a former member on the card as inactive", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
    [FIXTURES.eve, "guest"],
  ]);
  try {
    const alice = await token("alice");
    for (const outsider of [FIXTURES.eve, randomUUID()])
      expect((await create(alice, scratch.projectId, { assigneeIds: [outsider] })).status).toBe(409);
    let task = await card(await create(alice, scratch.projectId, { assigneeIds: [FIXTURES.bob] }));
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      scratch.projectId,
      FIXTURES.bob,
    ]);
    task = await card(await request("/api/v1/tasks/" + task.id, alice));
    expect(task.assignees).toEqual([{ id: FIXTURES.bob, name: "Борис", active: false }]);
    // Other changes keep the former member; adding them again is refused.
    task = await card(await patch(alice, task, { title: "Новое название", assigneeIds: [FIXTURES.bob] }));
    expect(ids(task.assignees)).toEqual([FIXTURES.bob]);
    task = await card(await patch(alice, task, { assigneeIds: [FIXTURES.alice] }));
    expect(ids(task.assignees)).toEqual([FIXTURES.alice]);
    const unavailable = await patch(alice, task, { assigneeIds: [FIXTURES.alice, FIXTURES.bob] });
    expect(unavailable.status).toBe(409);
    expect(await unavailable.json()).toMatchObject({ code: "assignee_unavailable" });
    // Followers too must be able to read the task.
    expect((await follow(alice, task.id, FIXTURES.eve)).status).toBe(409);
    expect(
      (await patch(alice, task, { assigneeIds: Array.from({ length: 11 }, () => randomUUID()) })).status,
    ).toBe(400);
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
it("separates card edits, workflow and following by capability and hides the task from outsiders", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member", { denied: ["edit_fields"] }],
  ]);
  try {
    const [alice, bob, eve] = await Promise.all([token("alice"), token("bob"), token("eve")]);
    let task = await card(await create(alice, scratch.projectId));
    expect((await patch(bob, task, { description })).status).toBe(403);
    expect((await patch(bob, task, { priority: "low", status: "doing" })).status).toBe(403);
    task = await card(await patch(bob, task, { status: "doing" }));
    // Following oneself needs only read; someone else's following needs edit_fields.
    expect(ids((await card(await follow(bob, task.id, FIXTURES.bob))).followers)).toContain(FIXTURES.bob);
    expect((await follow(bob, task.id, FIXTURES.alice, false)).status).toBe(403);
    const unfollowed = await card(await follow(bob, task.id, FIXTURES.bob, false));
    expect(ids(unfollowed.followers)).not.toContain(FIXTURES.bob);
    expect(unfollowed.version).toBe(task.version);
    // A repeated answer changes nothing and journals nothing new.
    await card(await follow(bob, task.id, FIXTURES.bob, false));
    const journal = await pool.query(
      "SELECT action,target_user_id FROM audit_log WHERE object_id=$1 AND action LIKE 'task.follower%' ORDER BY occurred_at",
      [task.id],
    );
    expect(journal.rows).toEqual([
      { action: "task.follower_added", target_user_id: FIXTURES.bob },
      { action: "task.follower_removed", target_user_id: FIXTURES.bob },
    ]);
    // Outside the project the task does not exist, by UUID or by key.
    for (const ref of [task.id, task.key])
      expect((await request("/api/v1/tasks/" + ref, eve)).status).toBe(404);
    expect((await patch(eve, task, { title: "Чужое" })).status).toBe(404);
    expect((await follow(eve, task.id, FIXTURES.eve)).status).toBe(404);
    // An archived project is read-only.
    await pool.query("UPDATE projects SET archived_at=now() WHERE id=$1", [scratch.projectId]);
    expect((await patch(alice, task, { title: "В архиве" })).status).toBe(403);
    expect((await request("/api/v1/tasks/" + task.key, alice)).status).toBe(200);
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
it("keeps the card's rules in the database itself", async () => {
  const scratch = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const task = await card(await create(await token("alice"), scratch.projectId));
    const reject = async (sql: string) =>
      expect(pool.query(sql + " WHERE id=$1", [task.id])).rejects.toThrow(/violates|invalid input/);
    await reject("UPDATE tasks SET priority='urgent'");
    await reject("UPDATE tasks SET type='epic'");
    await reject("UPDATE tasks SET due_date='1999-12-31'");
    await reject(`UPDATE tasks SET description='{"type":"paragraph"}'`);
    await reject("UPDATE tasks SET description='null'::jsonb");
    await reject(
      `UPDATE tasks SET description=jsonb_build_object('type','doc','content',repeat('я',150000))`,
    );
    const other = await pool.query<{ number: string }>(
      "SELECT number FROM tasks WHERE id<>$1 AND organization_id=$2 LIMIT 1",
      [task.id, FIXTURES.organization],
    );
    await reject(`UPDATE tasks SET number=${other.rows[0]!.number}`);
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
