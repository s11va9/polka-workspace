import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { pool, schemaDrift } from "@polka/db";
import { TaskCardSchema, TaskStructureSchema, type TaskCard, type TaskStructure } from "@polka/contracts";
import { taskChecklistItems } from "../../../apps/api/src/modules/tasks/infrastructure/schema.js";
import { request, token, FIXTURES, scratchProject, dropScratchProject, command } from "../../helpers.js";
afterAll(() => pool.end());
const card = async (r: Response) => {
  expect(r.status, await r.clone().text()).toBeLessThan(300);
  return TaskCardSchema.parse(await r.json());
};
const get = async (jwt: string, id: string) =>
  TaskStructureSchema.parse(await (await request(`/api/v1/tasks/${id}/structure`, jwt)).json());
const create = (jwt: string, p: string, fields: object = {}) =>
  request("/api/v1/tasks", jwt, "POST", command({ projectId: p, title: "F010 " + randomUUID(), ...fields }));
const patch = (jwt: string, t: Pick<TaskCard, "id" | "version">, fields: object) =>
  request(`/api/v1/tasks/${t.id}`, jwt, "PATCH", command(fields, t.version));
const check = (jwt: string, t: Pick<TaskStructure, "taskId" | "version">, payload: object) =>
  request(`/api/v1/tasks/${t.taskId}/checklist`, jwt, "POST", command(payload, t.version));
async function fixture() {
  const p = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
    [FIXTURES.eve, "guest"],
  ]);
  return { ...p, jwt: await token() };
}
test("canonical hierarchy, move/detach, cycle guard and project scope", async () => {
  const p = await fixture();
  const other = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const a = await card(await create(p.jwt, p.projectId));
    const b = await card(await create(p.jwt, p.projectId, { parentId: a.id }));
    expect((await get(p.jwt, a.id)).children.map((t) => t.id)).toEqual([b.id]);
    expect((await get(p.jwt, b.key)).parent?.id).toBe(a.id);
    expect((await patch(p.jwt, a, { parentId: b.id })).status).toBe(409);
    await expect(pool.query("UPDATE tasks SET parent_id=$1 WHERE id=$2", [b.id, a.id])).rejects.toMatchObject(
      { code: "23514" },
    );
    const foreign = await card(await create(p.jwt, other.projectId));
    expect((await patch(p.jwt, b, { parentId: foreign.id })).status).toBe(404);
    const detached = await card(await patch(p.jwt, b, { parentId: null }));
    expect(detached.parentId).toBeNull();
    expect((await get(p.jwt, a.id)).children).toEqual([]);
  } finally {
    await dropScratchProject(p.projectId);
    await dropScratchProject(other.projectId);
  }
});
test("checklist CRUD, order, assignee/date, summary and exact retry share one aggregate", async () => {
  const p = await fixture();
  try {
    const task = await card(await create(p.jwt, p.projectId));
    const input = command(
      { action: "add", text: "Первый пункт", assigneeId: FIXTURES.bob, dueDate: "2026-11-12" },
      task.version,
    );
    const path = `/api/v1/tasks/${task.id}/checklist`;
    let s = TaskStructureSchema.parse(await (await request(path, p.jwt, "POST", input)).json());
    expect(await (await request(path, p.jwt, "POST", input)).json()).toEqual(s);
    expect(s.checklist).toHaveLength(1);
    expect(s.checklist[0]?.assignee?.id).toBe(FIXTURES.bob);
    expect(
      (
        await request(path, p.jwt, "POST", {
          ...input,
          payload: { ...input.payload, text: "Другая команда" },
        })
      ).status,
    ).toBe(409);
    s = TaskStructureSchema.parse(
      await (await check(p.jwt, s, { action: "add", text: "Второй пункт" })).json(),
    );
    const first = s.checklist[0]!,
      second = s.checklist[1]!;
    s = TaskStructureSchema.parse(
      await (await check(p.jwt, s, { action: "reorder", itemIds: [second.id, first.id] })).json(),
    );
    expect(s.checklist.map((i) => i.id)).toEqual([second.id, first.id]);
    expect((await check(p.jwt, s, { action: "reorder", itemIds: [first.id] })).status).toBe(409);
    s = TaskStructureSchema.parse(
      await (await check(p.jwt, s, { action: "update", itemId: first.id, done: true })).json(),
    );
    const summary = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${task.id}`, p.jwt)).json());
    expect(summary.checklistProgress).toEqual({ done: 1, total: 2 });
    expect(summary.subtaskProgress).toEqual({ done: 0, total: 0 });
    s = TaskStructureSchema.parse(
      await (await check(p.jwt, s, { action: "remove", itemId: second.id })).json(),
    );
    expect(s.checklist.map((i) => i.id)).toEqual([first.id]);
    expect(await schemaDrift(taskChecklistItems, pool)).toEqual([]);
  } finally {
    await dropScratchProject(p.projectId);
  }
});
test("explicit completion policy never silently closes children/checklist and blocks reopening below strict done", async () => {
  const p = await fixture();
  try {
    let parent = await card(await create(p.jwt, p.projectId));
    const child = await card(await create(p.jwt, p.projectId, { parentId: parent.id }));
    expect((await patch(p.jwt, parent, { status: "done" })).status).toBe(409);
    parent = await card(await patch(p.jwt, parent, { status: "done", completionPolicy: "allow_open" }));
    expect(parent.status).toBe("done");
    expect((await get(p.jwt, parent.id)).children[0]?.status).toBe("todo");
    expect((await patch(p.jwt, parent, { completionPolicy: "block" })).status).toBe(409);
    await card(await patch(p.jwt, child, { status: "done" }));
    parent = await card(await patch(p.jwt, parent, { completionPolicy: "block" }));
    expect((await create(p.jwt, p.projectId, { parentId: parent.id })).status).toBe(409);
    const current = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${child.id}`, p.jwt)).json());
    expect((await patch(p.jwt, current, { status: "todo" })).status).toBe(409);
    expect(
      (await check(p.jwt, await get(p.jwt, parent.id), { action: "add", text: "Новая открытая работа" }))
        .status,
    ).toBe(409);
    parent = await card(await patch(p.jwt, parent, { status: "todo" }));
    let s = TaskStructureSchema.parse(
      await (
        await check(p.jwt, await get(p.jwt, parent.id), { action: "add", text: "Открытый пункт" })
      ).json(),
    );
    const fresh = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${parent.id}`, p.jwt)).json());
    expect((await patch(p.jwt, fresh, { status: "done" })).status).toBe(409);
    s = TaskStructureSchema.parse(
      await (await check(p.jwt, s, { action: "update", itemId: s.checklist[0]!.id, done: true })).json(),
    );
    await card(await patch(p.jwt, { id: parent.id, version: s.version }, { status: "done" }));
  } finally {
    await dropScratchProject(p.projectId);
  }
});
test("rights apply before replay; outsider and guest cannot read/write protected task structure", async () => {
  const p = await fixture();
  try {
    const t = await card(await create(p.jwt, p.projectId));
    const bob = await token("bob"),
      eve = await token("eve");
    await pool.query(
      "UPDATE project_members SET denied=ARRAY['manage_structure']::text[] WHERE project_id=$1 AND user_id=$2",
      [p.projectId, FIXTURES.bob],
    );
    expect((await create(bob, p.projectId, { parentId: t.id })).status).toBe(403);
    expect((await check(eve, await get(p.jwt, t.id), { action: "add", text: "Гость" })).status).toBe(404);
    const input = command({ action: "add", text: "Право проверяется до повтора" }, t.version);
    const path = `/api/v1/tasks/${t.id}/checklist`;
    expect((await request(path, bob, "POST", input)).status).toBe(200);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      p.projectId,
      FIXTURES.bob,
    ]);
    expect((await request(`/api/v1/tasks/${t.id}/structure`, bob)).status).toBe(404);
    expect((await request(path, bob, "POST", input)).status).toBe(404);
  } finally {
    await dropScratchProject(p.projectId);
  }
});
test("ticking a checklist item needs change_status even next to other fields", async () => {
  const p = await fixture();
  try {
    const t = await card(await create(p.jwt, p.projectId));
    let s = TaskStructureSchema.parse(
      await (await check(p.jwt, await get(p.jwt, t.id), { action: "add", text: "Пункт" })).json(),
    );
    const item = s.checklist[0]!;
    await pool.query(
      "UPDATE project_members SET denied=ARRAY['change_status']::text[] WHERE project_id=$1 AND user_id=$2",
      [p.projectId, FIXTURES.bob],
    );
    const bob = await token("bob");
    expect((await check(bob, s, { action: "update", itemId: item.id, done: true })).status).toBe(403);
    expect(
      (await check(bob, s, { action: "update", itemId: item.id, done: true, text: item.text })).status,
    ).toBe(403);
    s = await get(p.jwt, t.id);
    expect(s.checklist[0]?.done).toBe(false);
    expect(s.version).toBe(t.version + 1);
    s = TaskStructureSchema.parse(
      await (await check(bob, s, { action: "update", itemId: item.id, text: "Новый текст" })).json(),
    );
    expect(s.checklist[0]).toMatchObject({ text: "Новый текст", done: false });
  } finally {
    await dropScratchProject(p.projectId);
  }
});
test("parallel reparent cannot form a cycle", async () => {
  const p = await fixture();
  try {
    const a = await card(await create(p.jwt, p.projectId)),
      b = await card(await create(p.jwt, p.projectId));
    const responses = await Promise.all([
      patch(p.jwt, a, { parentId: b.id }),
      patch(p.jwt, b, { parentId: a.id }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const rows = await pool.query("SELECT id,parent_id FROM tasks WHERE project_id=$1", [p.projectId]);
    expect(rows.rows.filter((t) => t.parent_id).length).toBe(1);
  } finally {
    await dropScratchProject(p.projectId);
  }
});
test("parent close versus child creation has only one winning command", async () => {
  const p = await fixture();
  try {
    const parent = await card(await create(p.jwt, p.projectId));
    const responses = await Promise.all([
      patch(p.jwt, parent, { status: "done" }),
      create(p.jwt, p.projectId, { parentId: parent.id }),
    ]);
    expect(responses.filter((r) => r.ok)).toHaveLength(1);
    expect(responses.find((r) => !r.ok)?.status).toBe(409);
    const s = await get(p.jwt, parent.id);
    const now = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${parent.id}`, p.jwt)).json());
    expect(now.status !== "done" || s.children.length === 0).toBe(true);
  } finally {
    await dropScratchProject(p.projectId);
  }
});
test("concurrent checklist edits yield one version and one audit/outbox change", async () => {
  const p = await fixture();
  try {
    const t = await card(await create(p.jwt, p.projectId));
    const before = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM outbox_events WHERE scope_id=$1",
      [p.projectId],
    );
    const responses = await Promise.all([
      check(p.jwt, { taskId: t.id, version: t.version }, { action: "add", text: "A" }),
      check(p.jwt, { taskId: t.id, version: t.version }, { action: "add", text: "B" }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await get(p.jwt, t.id)).checklist).toHaveLength(1);
    expect(
      (
        await pool.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM audit_events WHERE scope_id=$1 AND action='task.checklist_updated'",
          [p.projectId],
        )
      ).rows[0]?.n,
    ).toBe(1);
    expect(
      (
        await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM outbox_events WHERE scope_id=$1", [
          p.projectId,
        ])
      ).rows[0]?.n,
    ).toBe((before.rows[0]?.n ?? 0) + 1);
  } finally {
    await dropScratchProject(p.projectId);
  }
});
