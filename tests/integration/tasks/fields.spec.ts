import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import {
  z,
  FieldDefinitionSchema,
  TaskCardSchema,
  TaskSchema,
  type FieldDefinition,
  type TaskCard,
} from "@polka/contracts";
import { request, token, FIXTURES, scratchProject, dropScratchProject, command } from "../../helpers.js";
import { commitWhileWaiting } from "../identity/locks.js";
// F-011: custom fields and stickers against the real API, PostgreSQL and Keycloak.
afterAll(() => pool.end());
const ok = async <T>(r: Response, schema: z.ZodType<T>) => {
  expect(r.status, await r.clone().text()).toBeLessThan(300);
  return schema.parse(await r.json());
};
const define = (jwt: string, projectId: string, payload: object) =>
  request(`/api/v1/projects/${projectId}/fields`, jwt, "POST", command(payload));
const change = (jwt: string, f: Pick<FieldDefinition, "id" | "projectId" | "version">, payload: object) =>
  request(`/api/v1/projects/${f.projectId}/fields/${f.id}`, jwt, "PATCH", command(payload, f.version));
const setFields = (jwt: string, t: Pick<TaskCard, "id" | "version">, fields: object) =>
  request(`/api/v1/tasks/${t.id}`, jwt, "PATCH", command({ fields }, t.version));
const newTask = async (jwt: string, projectId: string) =>
  ok(
    await request("/api/v1/tasks", jwt, "POST", command({ projectId, title: "F011 " + randomUUID() })),
    TaskCardSchema,
  );
const cardOf = async (jwt: string, id: string) =>
  ok(await request(`/api/v1/tasks/${id}`, jwt), TaskCardSchema);
const rowOf = async (jwt: string, projectId: string, id: string) =>
  (await ok(await request(`/api/v1/tasks?projectId=${projectId}`, jwt), z.array(TaskSchema))).find(
    (t) => t.id === id,
  );
const fieldsOf = async (jwt: string, projectId: string) =>
  ok(await request(`/api/v1/projects/${projectId}/fields`, jwt), z.array(FieldDefinitionSchema));
async function fixture() {
  const p = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
    [FIXTURES.eve, "guest"],
  ]);
  return { ...p, jwt: await token() };
}
const stageOptions = [
  { label: "Анализ", color: "blue" },
  { label: "Сборка", color: "green" },
];
test("eight types: the server checks every value; the card shows them, board cards show stickers", async () => {
  const p = await fixture();
  const other = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const def = async (payload: object) =>
      ok(await define(p.jwt, p.projectId, payload), FieldDefinitionSchema);
    const stage = await def({ name: "Этап", type: "select", showOnCard: true, options: stageOptions });
    const tags = await def({
      name: "Метки",
      type: "multiselect",
      options: [
        { label: "Фронт", color: "purple" },
        { label: "Бэк", color: "orange" },
      ],
    });
    const text = await def({ name: "Заказчик", type: "text" });
    const sum = await def({ name: "Бюджет", type: "number", showOnCard: true });
    const day = await def({ name: "Релиз", type: "date" });
    const owner = await def({ name: "Ответственный", type: "person", showOnCard: true });
    const flag = await def({ name: "Срочно", type: "checkbox" });
    const link = await def({ name: "Макет", type: "url" });
    expect((await fieldsOf(p.jwt, p.projectId)).map((f) => [f.name, f.position])).toEqual([
      ["Этап", 0],
      ["Метки", 1],
      ["Заказчик", 2],
      ["Бюджет", 3],
      ["Релиз", 4],
      ["Ответственный", 5],
      ["Срочно", 6],
      ["Макет", 7],
    ]);
    const task = await newTask(p.jwt, p.projectId);
    const saved = await ok(
      await setFields(p.jwt, task, {
        [stage.id]: stage.options[1]!.id,
        [tags.id]: tags.options.map((o) => o.id),
        [text.id]: "  ООО Ромашка ",
        [sum.id]: 125000.5,
        [day.id]: "2026-12-01",
        [owner.id]: FIXTURES.bob,
        [flag.id]: false,
        [link.id]: "https://polka.test/maket",
      }),
      TaskCardSchema,
    );
    expect(saved.version).toBe(task.version + 1);
    expect(saved.fields).toHaveLength(8);
    const value = (id: string) => saved.fields!.find((v) => v.fieldId === id);
    expect(value(text.id)?.value).toBe("ООО Ромашка");
    expect(value(flag.id)?.value).toBe(false);
    expect(value(owner.id)?.person).toMatchObject({ id: FIXTURES.bob, active: true });
    expect((await rowOf(p.jwt, p.projectId, task.id))?.stickers?.map((v) => v.fieldId)).toEqual([
      stage.id,
      sum.id,
      owner.id,
    ]);
    // A wrong shape is refused before anything changes.
    for (const [id, bad] of [
      [sum.id, "12"],
      [day.id, "2026-02-30"],
      [link.id, "javascript:alert(1)"],
      [stage.id, randomUUID()],
      [tags.id, [stage.options[0]!.id]],
      [flag.id, "да"],
      [text.id, "две\nстроки"],
      [owner.id, "alice"],
    ] as const)
      expect((await setFields(p.jwt, saved, { [id]: bad })).status, `${id} = ${String(bad)}`).toBe(400);
    // Only a manager or a member may be chosen; a field of another project does not exist here.
    expect((await setFields(p.jwt, saved, { [owner.id]: FIXTURES.eve })).status).toBe(409);
    const foreign = await ok(
      await define(p.jwt, other.projectId, { name: "Чужое", type: "text" }),
      FieldDefinitionSchema,
    );
    expect((await setFields(p.jwt, saved, { [foreign.id]: "x" })).status).toBe(404);
    expect((await cardOf(p.jwt, task.id)).version).toBe(saved.version);
    const cleared = await ok(await setFields(p.jwt, saved, { [text.id]: null }), TaskCardSchema);
    expect(cleared.fields!.map((v) => v.fieldId)).not.toContain(text.id);
    // The database keeps a value with a task and a field of one project, even for direct SQL.
    await expect(
      pool.query("INSERT INTO task_field_values(project_id,task_id,field_id,value) VALUES($1,$2,$3,$4)", [
        p.projectId,
        task.id,
        foreign.id,
        JSON.stringify("x"),
      ]),
    ).rejects.toMatchObject({ code: "23503" });
  } finally {
    await dropScratchProject(p.projectId);
    await dropScratchProject(other.projectId);
  }
});
test("schema changes never drop values: rename, recolour, archive an option, archive and restore the field", async () => {
  const p = await fixture();
  try {
    let stage = await ok(
      await define(p.jwt, p.projectId, {
        name: "Этап",
        type: "select",
        showOnCard: true,
        options: stageOptions,
      }),
      FieldDefinitionSchema,
    );
    const [analysis, build] = stage.options;
    let task = await newTask(p.jwt, p.projectId);
    task = await ok(await setFields(p.jwt, task, { [stage.id]: analysis!.id }), TaskCardSchema);
    stage = await ok(
      await change(p.jwt, stage, {
        name: "Фаза",
        options: [
          { id: analysis!.id, label: "Разбор", color: "red", archived: true },
          { id: build!.id, label: build!.label, color: build!.color },
          { label: "Готово", color: "gray" },
        ],
      }),
      FieldDefinitionSchema,
    );
    expect(stage.options.map((o) => [o.label, o.archived])).toEqual([
      ["Разбор", true],
      ["Сборка", false],
      ["Готово", false],
    ]);
    expect((await cardOf(p.jwt, task.id)).fields).toEqual([{ fieldId: stage.id, value: analysis!.id }]);
    // A new choice of the archived option is refused; the task that has it keeps it when saved again.
    const fresh = await newTask(p.jwt, p.projectId);
    expect((await setFields(p.jwt, fresh, { [stage.id]: analysis!.id })).status).toBe(409);
    task = await ok(await setFields(p.jwt, task, { [stage.id]: analysis!.id }), TaskCardSchema);
    // Options are archived, never removed.
    expect(
      (
        await change(p.jwt, stage, {
          options: stage.options.slice(1).map(({ id, label, color }) => ({ id, label, color })),
        })
      ).status,
    ).toBe(409);
    // An archived field keeps its values, hides them from cards and takes no new values.
    stage = await ok(await change(p.jwt, stage, { archived: true }), FieldDefinitionSchema);
    expect((await rowOf(p.jwt, p.projectId, task.id))?.stickers).toEqual([]);
    expect((await cardOf(p.jwt, task.id)).fields).toEqual([{ fieldId: stage.id, value: analysis!.id }]);
    expect((await setFields(p.jwt, task, { [stage.id]: build!.id })).status).toBe(409);
    // Its name is free for an active field; restoring needs a name no active field uses.
    const twin = await ok(
      await define(p.jwt, p.projectId, { name: "Фаза", type: "text" }),
      FieldDefinitionSchema,
    );
    expect((await change(p.jwt, stage, { archived: false })).status).toBe(409);
    stage = await ok(
      await change(p.jwt, stage, { archived: false, name: "Фаза (прежняя)" }),
      FieldDefinitionSchema,
    );
    expect((await rowOf(p.jwt, p.projectId, task.id))?.stickers).toEqual([
      { fieldId: stage.id, value: analysis!.id },
    ]);
    // The type is fixed: the API has no way to change it and the database refuses a direct change.
    expect((await change(p.jwt, twin, { type: "number" })).status).toBe(400);
    await expect(
      pool.query("UPDATE task_field_definitions SET type='number' WHERE id=$1", [twin.id]),
    ).rejects.toMatchObject({ code: "23514" });
    // Hiding from cards keeps the value on the task card.
    stage = await ok(await change(p.jwt, stage, { showOnCard: false }), FieldDefinitionSchema);
    expect((await rowOf(p.jwt, p.projectId, task.id))?.stickers).toEqual([]);
    expect((await cardOf(p.jwt, task.id)).fields).toEqual([{ fieldId: stage.id, value: analysis!.id }]);
  } finally {
    await dropScratchProject(p.projectId);
  }
});
test("rights: schema needs manage_structure, values edit_fields; guests and outsiders see nothing; rights apply before replay", async () => {
  const p = await fixture();
  const other = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const field = await ok(
      await define(p.jwt, p.projectId, { name: "Сумма", type: "number", showOnCard: true }),
      FieldDefinitionSchema,
    );
    const task = await newTask(p.jwt, p.projectId);
    const bob = await token("bob"),
      eve = await token("eve");
    await pool.query(
      "UPDATE project_members SET denied=ARRAY['manage_structure']::text[] WHERE project_id=$1 AND user_id=$2",
      [p.projectId, FIXTURES.bob],
    );
    expect((await define(bob, p.projectId, { name: "Своё", type: "text" })).status).toBe(403);
    expect((await change(bob, field, { name: "Чужое" })).status).toBe(403);
    expect(await fieldsOf(bob, p.projectId)).toHaveLength(1);
    const set = command({ fields: { [field.id]: 7 } }, task.version);
    expect((await request(`/api/v1/tasks/${task.id}`, bob, "PATCH", set)).status).toBe(200);
    await pool.query(
      "UPDATE project_members SET denied=ARRAY['edit_fields']::text[] WHERE project_id=$1 AND user_id=$2",
      [p.projectId, FIXTURES.bob],
    );
    expect((await request(`/api/v1/tasks/${task.id}`, bob, "PATCH", set)).status).toBe(403);
    expect((await request(`/api/v1/projects/${p.projectId}/fields`, eve)).status).toBe(404);
    expect((await define(eve, p.projectId, { name: "Гость", type: "text" })).status).toBe(404);
    expect((await request(`/api/v1/projects/${other.projectId}/fields`, bob)).status).toBe(404);
    expect((await define(bob, other.projectId, { name: "Чужой", type: "text" })).status).toBe(404);
    await pool.query("UPDATE projects SET archived_at=now() WHERE id=$1", [p.projectId]);
    expect((await define(p.jwt, p.projectId, { name: "Поздно", type: "text" })).status).toBe(403);
    expect(await fieldsOf(p.jwt, p.projectId)).toHaveLength(1);
  } finally {
    await dropScratchProject(p.projectId);
    await dropScratchProject(other.projectId);
  }
});
test("a value write waiting on a field that is being archived sees the archive and changes nothing", async () => {
  const p = await fixture();
  try {
    const field = await ok(
      await define(p.jwt, p.projectId, { name: "Сумма", type: "number" }),
      FieldDefinitionSchema,
    );
    const task = await newTask(p.jwt, p.projectId);
    const response = await commitWhileWaiting(
      (c) =>
        c.query("UPDATE task_field_definitions SET archived_at=now(),version=version+1 WHERE id=$1", [
          field.id,
        ]),
      () => setFields(p.jwt, task, { [field.id]: 5 }),
    );
    expect(response.status).toBe(409);
    expect(await cardOf(p.jwt, task.id)).toMatchObject({ version: task.version, fields: [] });
  } finally {
    await dropScratchProject(p.projectId);
  }
});
test("a field created while another schema change holds the project waits and then sees the taken name", async () => {
  const p = await fixture();
  try {
    const response = await commitWhileWaiting(
      async (c) => {
        await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          "polka:task-fields:" + p.projectId,
        ]);
        await c.query(
          "INSERT INTO task_field_definitions(id,organization_id,project_id,name,type,position) VALUES($1,$2,$3,'Этап','text',0)",
          [randomUUID(), FIXTURES.organization, p.projectId],
        );
      },
      () => define(p.jwt, p.projectId, { name: "этап", type: "number" }),
    );
    expect(response.status).toBe(409);
    expect(await fieldsOf(p.jwt, p.projectId)).toHaveLength(1);
  } finally {
    await dropScratchProject(p.projectId);
  }
});
test("schema changes: version conflicts, exact replay, order, limits, history, journal and one event each", async () => {
  const p = await fixture();
  try {
    const input = command({ name: "Этап", type: "select", options: stageOptions });
    const path = `/api/v1/projects/${p.projectId}/fields`;
    const first = await ok(await request(path, p.jwt, "POST", input), FieldDefinitionSchema);
    expect(await ok(await request(path, p.jwt, "POST", input), FieldDefinitionSchema)).toEqual(first);
    const second = await ok(
      await define(p.jwt, p.projectId, { name: "Сумма", type: "number" }),
      FieldDefinitionSchema,
    );
    const responses = await Promise.all([
      change(p.jwt, first, { name: "Фаза" }),
      change(p.jwt, first, { showOnCard: true }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const order = `/api/v1/projects/${p.projectId}/field-order`;
    expect((await request(order, p.jwt, "POST", command({ fieldIds: [second.id] }))).status).toBe(409);
    const ordered = await ok(
      await request(order, p.jwt, "POST", command({ fieldIds: [second.id, first.id] })),
      z.array(FieldDefinitionSchema),
    );
    expect(ordered.map((f) => [f.id, f.position])).toEqual([
      [second.id, 0],
      [first.id, 1],
    ]);
    const events = await pool.query<{ version: number }>(
      "SELECT (event->>'aggregateVersion')::int AS version FROM outbox_events WHERE scope_id=$1 AND event->>'eventType'='project.fields_changed' ORDER BY created_at",
      [p.projectId],
    );
    expect(events.rows.map((e) => e.version)).toEqual([1, 2, 3, 4]);
    const history = await pool.query<{ action: string }>(
      "SELECT action FROM audit_events WHERE scope_id=$1 AND action LIKE 'task_field.%' ORDER BY created_at",
      [p.projectId],
    );
    expect(history.rows.map((h) => h.action)).toEqual([
      "task_field.created",
      "task_field.created",
      "task_field.updated",
      "task_field.reordered",
    ]);
    const journal = await pool.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE object_id=$1 AND action LIKE 'project.field%' ORDER BY occurred_at",
      [p.projectId],
    );
    expect(journal.rows.map((j) => j.action)).toEqual([
      "project.field_created",
      "project.field_created",
      "project.field_updated",
      "project.fields_reordered",
    ]);
    // 50 active fields at most.
    for (let n = 0; n < 48; n++)
      await pool.query(
        "INSERT INTO task_field_definitions(id,organization_id,project_id,name,type,position) VALUES($1,$2,$3,$4,'text',$5)",
        [randomUUID(), FIXTURES.organization, p.projectId, "Поле " + n, n + 2],
      );
    expect((await define(p.jwt, p.projectId, { name: "Пятьдесят первое", type: "text" })).status).toBe(409);
  } finally {
    await dropScratchProject(p.projectId);
  }
});
