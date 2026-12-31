import { test, expect, afterAll } from "vitest";
import { pool } from "@polka/db";
import {
  TaskCardSchema,
  TaskStructureSchema,
  WorkTemplateSchema,
  WorkTemplateCardSchema,
  WorkTemplateResultSchema,
  FieldDefinitionSchema,
  BoardResultSchema,
} from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
async function task(jwt: string, projectId: string, title: string, extra: Record<string, unknown> = {}) {
  const r = await request("/api/v1/tasks", jwt, "POST", command({ projectId, title, ...extra }));
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
async function card(jwt: string, id: string) {
  return TaskCardSchema.parse(await (await request(`/api/v1/tasks/${id}`, jwt)).json());
}
async function saved(jwt: string, projectId: string, sourceTaskId?: string) {
  const sourceVersion = sourceTaskId ? (await card(jwt, sourceTaskId)).version : 1;
  const r = await request(`/api/v1/projects/${projectId}/work-templates`, jwt, "POST", {
    commandId: crypto.randomUUID(),
    expectedSourceVersion: sourceVersion,
    payload: { name: "Структура запуска", ...(sourceTaskId ? { sourceTaskId } : {}) },
  });
  expect(r.status).toBe(200);
  return WorkTemplateCardSchema.parse(await r.json());
}
test("task template immutable revisions, reset checklist, fresh identities/field options, date shift, concurrent CID and source revocation", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    dest = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token(),
    eve = await token("eve");
  try {
    let root = await task(jwt, f.projectId, "Запуск", {
      startDate: "2026-10-01",
      dueDate: "2026-10-02",
      assigneeIds: [FIXTURES.bob],
    });
    const child = await task(jwt, f.projectId, "Подготовка", { parentId: root.id });
    const checklist = TaskStructureSchema.parse(
      await (
        await request(
          `/api/v1/tasks/${root.id}/checklist`,
          jwt,
          "POST",
          command(
            { action: "add", text: "Проверить запуск", assigneeId: FIXTURES.bob, dueDate: "2026-10-01" },
            root.version,
          ),
        )
      ).json(),
    );
    await request(
      `/api/v1/tasks/${root.id}/checklist`,
      jwt,
      "POST",
      command({ action: "update", itemId: checklist.checklist[0]!.id, done: true }, checklist.version),
    );
    const field = FieldDefinitionSchema.parse(
      await (
        await request(
          `/api/v1/projects/${f.projectId}/fields`,
          jwt,
          "POST",
          command({
            name: "Среда запуска",
            type: "select",
            options: [{ label: "Стейджинг", color: "blue" }],
          }),
        )
      ).json(),
    );
    root = await card(jwt, root.id);
    root = TaskCardSchema.parse(
      await (
        await request(
          `/api/v1/tasks/${root.id}`,
          jwt,
          "PATCH",
          command(
            { fields: { [field.id]: field.options[0]!.id }, cover: "purple", completionPolicy: "allow_open" },
            root.version,
          ),
        )
      ).json(),
    );
    const template = await saved(jwt, f.projectId, root.id),
      preview = WorkTemplateSchema.parse(
        await (await request(`/api/v1/work-templates/${template.id}`, jwt)).json(),
      );
    expect(preview.snapshot.tasks).toHaveLength(2);
    expect(preview.snapshot.tasks.find((t) => t.id === root.id)!.checklist[0]!.text).toBe("Проверить запуск");
    const oldRevision = template.revisionId;
    await request(
      `/api/v1/tasks/${root.id}`,
      jwt,
      "PATCH",
      command({ title: "Обновлённый запуск" }, root.version),
    );
    const next = WorkTemplateCardSchema.parse(
      await (
        await request(
          `/api/v1/work-templates/${template.id}`,
          jwt,
          "PATCH",
          command({ refresh: true }, template.version),
        )
      ).json(),
    );
    expect(next.revisionId).not.toBe(oldRevision);
    expect(
      WorkTemplateSchema.parse(
        await (await request(`/api/v1/work-templates/${template.id}?revisionId=${oldRevision}`, jwt)).json(),
      ).snapshot.tasks[0]!.title,
    ).toBe("Запуск");
    const b = (await (await request(`/api/v1/projects/${dest.projectId}/boards`, jwt)).json())[0];
    const apply = command({
        revisionId: oldRevision,
        projectId: dest.projectId,
        boardId: b.id,
        dateOffsetDays: 3,
      }),
      url = `/api/v1/work-templates/${template.id}/apply`;
    const replies = await Promise.all([request(url, jwt, "POST", apply), request(url, jwt, "POST", apply)]);
    expect(replies.map((r) => r.status)).toEqual([200, 200]);
    const cloned = WorkTemplateResultSchema.parse(await replies[0]!.json());
    expect(await replies[1]!.json()).toEqual(cloned);
    expect(cloned.taskIds).toHaveLength(2);
    expect(cloned.taskIds).not.toContain(root.id);
    expect(cloned.taskIds).not.toContain(child.id);
    const copy = await card(jwt, cloned.rootTaskIds[0]!);
    expect(copy.title).toBe("Запуск");
    expect(copy.dueDate).toBe("2026-10-05");
    expect(copy.status).toBe("todo");
    expect(copy.cover).toBe("purple");
    expect(copy.completionPolicy).toBe("allow_open");
    expect(copy.assignees).toEqual([]);
    const structure = TaskStructureSchema.parse(
      await (await request(`/api/v1/tasks/${copy.id}/structure`, jwt)).json(),
    );
    expect(structure.children).toHaveLength(1);
    expect(structure.checklist[0]).toMatchObject({ done: false, assignee: null, dueDate: "2026-10-04" });
    expect(structure.checklist[0]!.id).not.toBe(checklist.checklist[0]!.id);
    const copiedField = FieldDefinitionSchema.parse(
      (await (await request(`/api/v1/projects/${dest.projectId}/fields`, jwt)).json()).find(
        (x: { name: string }) => x.name === "Среда запуска",
      ),
    );
    expect(copiedField.id).not.toBe(field.id);
    expect(copiedField.options[0]!.id).not.toBe(field.options[0]!.id);
    expect(copy.fields!.find((v) => v.fieldId === copiedField.id)!.value).toBe(copiedField.options[0]!.id);
    expect((await request(`/api/v1/work-templates/${template.id}`, eve)).status).toBe(404);
    expect((await request(`/api/v1/projects/${f.projectId}/work-templates`, eve)).status).toBe(404);
    expect(
      (await request(url, jwt, "POST", { ...apply, payload: { ...apply.payload, dateOffsetDays: 4 } }))
        .status,
    ).toBe(409);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.alice,
    ]);
    expect((await request(url, jwt, "POST", apply)).status).toBe(404);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM tasks WHERE project_id=$1", [dest.projectId])).rows[0]
        .n,
    ).toBe(2);
  } finally {
    await dropScratchProject(f.projectId);
    await dropScratchProject(dest.projectId);
  }
});
test("project template clones boards/columns/fields/internal graph and creator-only membership; rejects partial batch and archives/CAS", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token();
  let projectId = "";
  try {
    const first = await task(jwt, f.projectId, "Первая", { dueDate: "2026-10-01" }),
      second = await task(jwt, f.projectId, "Поздняя", { dueDate: "2199-12-31" });
    const br = await request(
      `/api/v1/projects/${f.projectId}/board-commands`,
      jwt,
      "POST",
      command({ action: "createBoard", name: "Фронт" }),
    );
    expect(br.status).toBe(200);
    const board = BoardResultSchema.parse(await br.json());
    const col = await request(
      `/api/v1/projects/${f.projectId}/board-commands`,
      jwt,
      "POST",
      command(
        { action: "createColumn", boardId: board.boardId, name: "Ожидание", state: "todo", tone: "rose" },
        board.version,
      ),
    );
    expect(col.status).toBe(200);
    const link = await request(
      `/api/v1/tasks/${first.id}/links`,
      jwt,
      "POST",
      command({ action: "add", kind: "blocks", targetId: second.id }, first.version),
    );
    expect(link.status).toBe(200);
    const t = await saved(jwt, f.projectId),
      url = `/api/v1/work-templates/${t.id}/apply`,
      failed = command({ revisionId: t.revisionId, name: "Не сохранять частично", dateOffsetDays: 1 });
    expect((await request(url, jwt, "POST", failed)).status).toBe(400);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM projects WHERE name='Не сохранять частично'")).rows[0]
        .n,
    ).toBe(0);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM idempotency_records WHERE command_type='work_template.apply' AND command_id=$1",
          [failed.commandId],
        )
      ).rows[0].n,
    ).toBe(0);
    const applied = WorkTemplateResultSchema.parse(
      await (
        await request(
          url,
          jwt,
          "POST",
          command({ revisionId: t.revisionId, name: "Структура проекта", dateOffsetDays: 0 }),
        )
      ).json(),
    );
    projectId = applied.projectId;
    expect(projectId).not.toBe(f.projectId);
    expect(applied.taskIds).toHaveLength(2);
    const members = (
      await pool.query("SELECT user_id,role FROM project_members WHERE project_id=$1", [projectId])
    ).rows;
    expect(members).toEqual([{ user_id: FIXTURES.alice, role: "manager" }]);
    const newBoards = await (await request(`/api/v1/projects/${projectId}/boards`, jwt)).json();
    expect(newBoards.map((x: { name: string }) => x.name)).toEqual(["Основная", "Фронт"]);
    expect(newBoards.some((x: { id: string }) => x.id === board.boardId)).toBe(false);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM board_columns WHERE project_id=$1 AND name='Ожидание'",
          [projectId],
        )
      ).rows[0].n,
    ).toBe(1);
    const graph = (
      await pool.query("SELECT source_id,target_task_id FROM task_links WHERE source_id=ANY($1::uuid[])", [
        applied.taskIds,
      ])
    ).rows;
    expect(graph).toHaveLength(1);
    expect(applied.taskIds).toContain(graph[0].source_id);
    expect(applied.taskIds).toContain(graph[0].target_task_id);
    const archive = command({ archived: true }, t.version);
    expect((await request(`/api/v1/work-templates/${t.id}`, jwt, "PATCH", archive)).status).toBe(200);
    expect((await request(`/api/v1/work-templates/${t.id}`, jwt, "PATCH", archive)).status).toBe(200);
    expect(
      (await request(`/api/v1/work-templates/${t.id}`, jwt, "PATCH", command({ name: "stale" }, t.version)))
        .status,
    ).toBe(409);
    expect(
      (
        await request(
          url,
          jwt,
          "POST",
          command({ revisionId: t.revisionId, name: "Архив не применяется", dateOffsetDays: 0 }),
        )
      ).status,
    ).toBe(409);
    await expect(
      pool.query("UPDATE work_template_revisions SET snapshot=snapshot WHERE id=$1", [t.revisionId]),
    ).rejects.toMatchObject({ code: "23514" });
  } finally {
    if (projectId) await dropScratchProject(projectId);
    await dropScratchProject(f.projectId);
  }
});
