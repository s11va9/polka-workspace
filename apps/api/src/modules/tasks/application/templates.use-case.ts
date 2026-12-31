import { randomUUID } from "node:crypto";
import type { PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  WorkSnapshotSchema,
  CreateTaskSchema,
  UpdateTaskSchema,
  CreateFieldSchema,
  LinkCommandSchema,
  ChecklistDate,
  BoardTone,
  type WorkSnapshot,
} from "@polka/contracts";
import { requireActiveProject, journal } from "../../identity/index.js";
import { assertVersion, emit } from "../../../commands.js";
import { createTaskWithin, updateTaskWithin } from "./tasks.use-case.js";
import { createFieldWithin } from "./fields.use-case.js";
import { editTaskLinksWithin } from "./links.use-case.js";
import { lockProjectTree } from "./subtasks.use-case.js";
import * as tasks from "../infrastructure/task.repository.js";
import * as fields from "../infrastructure/fields.repository.js";
import * as boards from "../infrastructure/boards.repository.js";
const reject = (s: string) => new DomainError("template_conflict", 409, s);
export { lockProjectTree as lockTemplateProject } from "./subtasks.use-case.js";
// Source owner owns all SQL/projections and guards. Consumers must not inspect Task repositories.
export async function guardWorkTemplateSource(
  c: PoolClient,
  actor: Actor,
  projectId: string,
  taskId: string | null,
  copy = false,
) {
  await requireActiveProject(actor, projectId, copy ? ["read", "export"] : "read", c);
  if (taskId) {
    const row = await tasks.findById(c, actor.organizationId, taskId);
    if (!row || row.project_id !== projectId || row.archived || row.deleted || row.board_archived)
      throw new DomainError("not_found", 404, "Источник шаблона недоступен");
  }
}
export async function captureWorkSnapshot(
  c: PoolClient,
  actor: Actor,
  projectId: string,
  taskId: string | null,
  expectedVersion?: number,
): Promise<WorkSnapshot> {
  await lockProjectTree(c, projectId);
  await guardWorkTemplateSource(c, actor, projectId, taskId, true);
  const version = taskId
    ? (await tasks.findById(c, actor.organizationId, taskId))!.version
    : (await c.query<{ version: number }>("SELECT version FROM projects WHERE id=$1", [projectId])).rows[0]!
        .version;
  if (expectedVersion !== undefined) assertVersion(version, expectedVersion);
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["polka:task-fields:" + projectId]);
  // All source Task writes use project-tree locks; field schema writers use the schema lock above.
  const rows: { id: string; parent_id: string | null }[] = [];
  if (taskId) {
    rows.push({ id: taskId, parent_id: null });
    let frontier = [taskId];
    for (let depth = 0; frontier.length && depth < 20; depth++) {
      const next = (
        await c.query<{ id: string; parent_id: string | null }>(
          `SELECT t.id,t.parent_id FROM tasks t JOIN project_boards b ON b.id=t.board_id WHERE t.parent_id=ANY($1::uuid[]) AND t.project_id=$2 AND t.organization_id=$3 AND t.archived_at IS NULL AND t.deleted_at IS NULL AND b.archived_at IS NULL ORDER BY t.id LIMIT $4`,
          [frontier, projectId, actor.organizationId, 102 - rows.length],
        )
      ).rows;
      rows.push(...next);
      if (rows.length > 100) break;
      frontier = next.map((x) => x.id);
      if (depth === 19 && frontier.length) throw reject("Глубина шаблона больше 20 уровней");
    }
  } else
    rows.push(
      ...(
        await c.query<{ id: string; parent_id: string | null }>(
          `SELECT t.id,t.parent_id FROM tasks t JOIN project_boards b ON b.id=t.board_id WHERE t.project_id=$1 AND t.organization_id=$2 AND t.archived_at IS NULL AND t.deleted_at IS NULL AND b.archived_at IS NULL ORDER BY t.board_rank,t.id LIMIT 101`,
          [projectId, actor.organizationId],
        )
      ).rows,
    );
  if (rows.length > 100) throw reject("Шаблон ограничен 100 задачами. Выберите меньшую структуру.");
  const ids = new Set(rows.map((x) => x.id));
  if (rows.some((x) => x.id !== taskId && x.parent_id && !ids.has(x.parent_id)))
    throw reject("В структуре есть недоступный или архивный родитель. Восстановите его перед сохранением.");
  const definitions = (await fields.list(c, actor.organizationId, projectId)).filter((x) => !x.archived);
  const values = await fields.valuesOf(c, [...ids], false),
    used = new Set(values.map((x) => x.field_id));
  const selected = definitions.filter((x) => !taskId || used.has(x.id));
  const definitionsById = new Map(selected.map((x) => [x.id, x]));
  const snapshotTasks: WorkSnapshot["tasks"] = [];
  for (const id of ids) {
    const row = (await tasks.findById(c, actor.organizationId, id))!;
    const wanted = values.filter(
      (x) => x.task_id === id && definitionsById.has(x.field_id) && x.type !== "person",
    );
    for (const v of wanted) {
      const f = definitionsById.get(v.field_id)!;
      if (
        ["select", "multiselect", "sprint"].includes(f.type) &&
        (Array.isArray(v.value) ? v.value : [v.value]).some((o) =>
          f.options.some((x) => x.id === o && x.archived),
        )
      )
        throw reject("Значение использует архивный вариант поля. Очистите его или восстановите вариант.");
    }
    const checklist = (
      await c.query<{ text: string; dueDate: string | null }>(
        `SELECT text,due_date::text AS "dueDate" FROM task_checklist_items WHERE task_id=$1 ORDER BY position,id`,
        [id],
      )
    ).rows;
    snapshotTasks.push({
      id,
      parentId: id === taskId ? null : row.parent_id,
      boardId: row.board_id,
      columnId: row.column_id,
      title: row.title,
      description: row.description,
      type: row.type,
      priority: row.priority,
      cover: BoardTone.nullable().parse(row.cover),
      completionPolicy: row.completion_policy,
      startDate: row.start_date,
      dueDate: row.due_date,
      milestone: row.milestone,
      values: wanted.map((v) => ({ fieldId: v.field_id, value: v.value })),
      checklist,
    });
  }
  const snapshotBoards: WorkSnapshot["boards"] = [];
  for (const b of (await boards.boards(c, projectId)).filter(
    (x) => !x.archived && (!taskId || snapshotTasks.some((t) => t.boardId === x.id)),
  )) {
    const columns = (await boards.columns(c, b.id))
      .filter((x) => !x.archived)
      .map((x) => ({ id: x.id, name: x.name, state: x.state, tone: x.tone }));
    if (!["todo", "doing", "done"].every((s) => columns.some((x) => x.state === s)))
      throw reject("На доске отсутствует активная колонка состояния");
    snapshotBoards.push({ id: b.id, name: b.name, columns });
  }
  const links = (
    await c.query<{ sourceId: string; targetId: string; kind: "related" | "blocks" }>(
      `SELECT source_id AS "sourceId",target_task_id AS "targetId",kind FROM task_links WHERE source_id=ANY($1::uuid[]) AND target_task_id=ANY($1::uuid[]) AND kind IN('related','blocks') ORDER BY id LIMIT 1001`,
      [[...ids]],
    )
  ).rows;
  if (links.length > 1000) throw reject("Больше 1000 внутренних связей");
  const result = WorkSnapshotSchema.safeParse({
    schemaVersion: 1,
    kind: taskId ? "task" : "project",
    tasks: snapshotTasks,
    boards: snapshotBoards,
    links,
    fields: selected.map((x) => ({
      id: x.id,
      projectId,
      name: x.name,
      type: x.type,
      showOnCard: x.show_on_card,
      position: x.position,
      archived: false,
      version: x.version,
      options: x.options.filter((o) => !o.archived),
    })),
    omitted: [
      "Архив и корзина",
      "Участники, исполнители и поля типа «человек»",
      "История, обсуждения, уведомления и приглашения",
      "Приватные вложения и страницы документов",
      "Оценки, факты времени и активные таймеры",
      "Внешние связи и повторения",
      "Состояния задач и отметки чек-листа: новые задачи начнутся в todo",
    ],
  });
  if (!result.success)
    throw reject("Структура превышает лимиты шаблона или содержит неподдерживаемые данные");
  return result.data;
}
function shifted(day: string | null, offset: number) {
  if (!day) return null;
  return ChecklistDate.parse(
    new Date(Date.parse(day + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10),
  );
}
// Task-owned atomic initialization of a NEW, empty project. No reset of an existing project allowed.
export async function initializeTemplateProject(
  c: PoolClient,
  actor: Actor,
  projectId: string,
  snapshot: WorkSnapshot,
  commandId: string,
) {
  await requireActiveProject(actor, projectId, "manage_structure", c);
  if ((await c.query("SELECT 1 FROM tasks WHERE project_id=$1 LIMIT 1", [projectId])).rowCount)
    throw reject("Проект уже содержит задачи");
  await c.query("DELETE FROM project_boards WHERE project_id=$1", [projectId]);
  await c.query("DELETE FROM task_field_definitions WHERE project_id=$1", [projectId]);
  const boardMap = new Map<string, string>();
  for (const [i, b] of snapshot.boards.entries()) {
    const id = randomUUID();
    boardMap.set(b.id, id);
    await c.query(
      "INSERT INTO project_boards(id,project_id,organization_id,name,position) VALUES($1,$2,$3,$4,$5)",
      [id, projectId, actor.organizationId, b.name, i],
    );
    for (const [pos, col] of b.columns.entries())
      await c.query(
        "INSERT INTO board_columns(id,project_id,board_id,name,state,tone,position) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [randomUUID(), projectId, id, col.name, col.state, col.tone, pos],
      );
  }
  await journal(c, {
    organizationId: actor.organizationId,
    actor,
    action: "project.boards_changed",
    objectType: "project",
    objectId: projectId,
    correlationId: commandId,
  });
  await emit(
    c,
    actor,
    {
      eventType: "project.boards_changed",
      aggregateId: projectId,
      aggregateVersion: 1,
      scopeId: projectId,
      payload: { projectId },
    },
    commandId,
  );
  return boardMap;
}
export async function applyWorkSnapshot(
  c: PoolClient,
  actor: Actor,
  projectId: string,
  snapshot: WorkSnapshot,
  offset: number,
  boardMap: Map<string, string>,
) {
  await lockProjectTree(c, projectId);
  await requireActiveProject(actor, projectId, ["create", "edit_fields", "manage_structure"], c);
  const fieldMap = new Map<string, string>(),
    optionMap = new Map<string, string>();
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["polka:task-fields:" + projectId]);
  for (const f of snapshot.fields) {
    let dest = (await fields.list(c, actor.organizationId, projectId)).find(
      (x) => !x.archived && x.name.toLocaleLowerCase("ru") === f.name.toLocaleLowerCase("ru"),
    );
    if (!dest) {
      const created = await createFieldWithin(
        c,
        actor,
        projectId,
        CreateFieldSchema.parse({
          commandId: randomUUID(),
          payload: {
            name: f.name,
            type: f.type,
            showOnCard: f.showOnCard,
            options: f.options.map(({ label, color, startDate, endDate }) => ({
              label,
              color,
              startDate,
              endDate,
            })),
          },
        }),
      );
      dest = await fields.find(c, actor.organizationId, projectId, created.id);
    }
    if (!dest || dest.type !== f.type) throw reject("Тип одноимённого поля в целевом проекте отличается");
    fieldMap.set(f.id, dest.id);
    for (const o of f.options) {
      const mapped = dest.options.find(
        (x) => !x.archived && x.label === o.label && x.startDate === o.startDate && x.endDate === o.endDate,
      );
      if (!mapped)
        throw reject(
          "В целевом поле нет варианта из шаблона. Настройте варианты или создайте отдельный проект.",
        );
      optionMap.set(o.id, mapped.id);
    }
  }
  const taskMap = new Map<string, string>(),
    pending = [...snapshot.tasks];
  while (pending.length) {
    const index = pending.findIndex((t) => !t.parentId || taskMap.has(t.parentId));
    if (index < 0) throw reject("Цикл или отсутствующий родитель в шаблоне");
    const t = pending.splice(index, 1)[0]!,
      boardId = boardMap.get(t.boardId);
    if (!boardId) throw reject("Целевая доска недоступна");
    const col = (await boards.columns(c, boardId)).find((x) => !x.archived && x.state === "todo");
    if (!col) throw reject("В целевой доске нет колонки todo");
    let created = await createTaskWithin(
      c,
      actor,
      CreateTaskSchema.parse({
        commandId: randomUUID(),
        payload: {
          projectId,
          boardId,
          columnId: col.id,
          parentId: t.parentId ? taskMap.get(t.parentId) : undefined,
          title: t.title,
          description: t.description ?? undefined,
          type: t.type,
          priority: t.priority,
          startDate: shifted(t.startDate, offset) ?? undefined,
          dueDate: shifted(t.dueDate, offset) ?? undefined,
          milestone: t.milestone,
        },
      }),
    );
    taskMap.set(t.id, created.id);
    for (const [position, item] of t.checklist.entries())
      await c.query(
        "INSERT INTO task_checklist_items(id,task_id,text,position,due_date) VALUES($1,$2,$3,$4,$5)",
        [randomUUID(), created.id, item.text, position, shifted(item.dueDate, offset)],
      );
    const values: Record<string, unknown> = {};
    for (const v of t.values) {
      const definition = snapshot.fields.find((f) => f.id === v.fieldId)!;
      const value =
        definition.type === "date"
          ? shifted(String(v.value), offset)
          : ["select", "sprint"].includes(definition.type)
            ? optionMap.get(String(v.value))
            : definition.type === "multiselect"
              ? (v.value as string[]).map((x) => optionMap.get(x))
              : v.value;
      values[fieldMap.get(v.fieldId)!] = value;
    }
    created = await updateTaskWithin(
      c,
      actor,
      created.id,
      UpdateTaskSchema.parse({
        commandId: randomUUID(),
        expectedVersion: created.version,
        payload: {
          cover: t.cover,
          completionPolicy: t.completionPolicy,
          ...(Object.keys(values).length ? { fields: values } : {}),
        },
      }),
    );
  }
  for (const l of snapshot.links) {
    const id = taskMap.get(l.sourceId)!,
      targetId = taskMap.get(l.targetId)!;
    const row = (await tasks.findById(c, actor.organizationId, id))!;
    await editTaskLinksWithin(
      c,
      actor,
      id,
      LinkCommandSchema.parse({
        commandId: randomUUID(),
        expectedVersion: row.version,
        payload: { action: "add", kind: l.kind, targetId },
      }),
    );
  }
  return {
    projectId,
    taskIds: [...taskMap.values()],
    rootTaskIds: snapshot.tasks.filter((t) => !t.parentId).map((t) => taskMap.get(t.id)!),
  };
}

// Destination lookup stays Task-owned, under the caller's project tree lock.
export async function guardTemplateBoard(c: PoolClient, actor: Actor, projectId: string, boardId: string) {
  await requireActiveProject(actor, projectId, ["create", "edit_fields", "manage_structure"], c);
  const board = await boards.board(c, boardId, projectId);
  if (!board || board.archived) throw new DomainError("not_found", 404, "Доска недоступна");
}
