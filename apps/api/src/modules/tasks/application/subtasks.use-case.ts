import { randomUUID } from "node:crypto";
import { pool, transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { Id, TaskStructureSchema, type ChecklistCommand, type TaskStructure } from "@polka/contracts";
import { requireProject, memberAccess, people, journal } from "../../identity/index.js";
import { idempotent, emit } from "../../../commands.js";
import * as tasks from "../infrastructure/task.repository.js";
import {
  assertVersion,
  assertAssignable,
  parseKey,
  checklistCapabilities,
  assertTaskWritable,
} from "../domain/task.js";
const reject = (message: string) => new DomainError("structure_conflict", 409, message);
export async function lockProjectTree(c: PoolClient, projectId: string) {
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["polka:task-tree:" + projectId]);
}
export async function assertOpenAllowed(c: PoolClient, parentId: string | null) {
  if (!parentId) return;
  const r = await c.query(
    `WITH RECURSIVE ancestors AS (
    SELECT id,parent_id,status,completion_policy FROM tasks WHERE id=$1
    UNION SELECT t.id,t.parent_id,t.status,t.completion_policy FROM tasks t JOIN ancestors a ON t.id=a.parent_id
  ) SELECT 1 FROM ancestors WHERE status='done' AND completion_policy='block' LIMIT 1`,
    [parentId],
  );
  if (r.rowCount)
    throw reject("Сначала откройте завершённого родителя или выберите политику «Оставить работу открытой».");
}
export async function assertParent(
  c: PoolClient,
  org: string,
  project: string,
  id: string | null,
  parentId: string | null,
  status: string,
) {
  if (!parentId) return;
  const parent = await tasks.findById(c, org, parentId);
  if (!parent || parent.archived || parent.deleted || parent.board_archived || parent.project_id !== project)
    throw new DomainError("not_found", 404, "Родитель не найден в проекте");
  const ancestors = await c.query<{ id: string; depth: number }>(
    `WITH RECURSIVE a AS (
    SELECT id,parent_id,1 AS depth FROM tasks WHERE id=$1
    UNION ALL SELECT t.id,t.parent_id,a.depth+1 FROM tasks t JOIN a ON t.id=a.parent_id WHERE a.depth<21
  ) SELECT id,depth FROM a`,
    [parentId],
  );
  if (ancestors.rows.some((a) => a.id === id)) throw reject("Нельзя создать цикл подзадач");
  const height = id
    ? await c.query<{ height: number; open: boolean }>(
        `WITH RECURSIVE d AS (
    SELECT id,status,1 AS depth FROM tasks WHERE id=$1
    UNION ALL SELECT t.id,t.status,d.depth+1 FROM tasks t JOIN d ON t.parent_id=d.id WHERE d.depth<21
  ) SELECT coalesce(max(depth),1)::int AS height,coalesce(bool_or(depth>1 AND status<>'done'),false) AS open FROM d`,
        [id],
      )
    : null;
  if (ancestors.rows.length + (height?.rows[0]?.height ?? 1) > 20)
    throw reject("Максимум 20 уровней подзадач");
  const count = await c.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM tasks WHERE archived_at IS NULL AND deleted_at IS NULL AND parent_id=$1 AND ($2::uuid IS NULL OR id<>$2)",
    [parentId, id],
  );
  if ((count.rows[0]?.n ?? 0) >= 200) throw reject("Максимум 200 непосредственных подзадач");
  if (status !== "done" || height?.rows[0]?.open) await assertOpenAllowed(c, parentId);
}
export async function assertCompletion(c: PoolClient, id: string, status: string, policy: string) {
  if (status !== "done" || policy !== "block") return;
  const r = await c.query(
    `WITH RECURSIVE descendants AS (
    SELECT id,status FROM tasks WHERE archived_at IS NULL AND deleted_at IS NULL AND parent_id=$1
    UNION ALL SELECT t.id,t.status FROM tasks t JOIN descendants d ON t.parent_id=d.id WHERE t.archived_at IS NULL AND t.deleted_at IS NULL
  ) SELECT 1 WHERE EXISTS(SELECT 1 FROM descendants WHERE status<>'done') OR EXISTS(SELECT 1 FROM task_checklist_items WHERE task_id=$1 AND NOT done)`,
    [id],
  );
  if (r.rowCount)
    throw reject(
      "Есть открытые подзадачи или пункты чек-листа. Завершите их либо явно выберите «Оставить работу открытой».",
    );
}
type Db = typeof pool | PoolClient;
async function structure(db: Db, actor: Actor, row: tasks.TaskRow): Promise<TaskStructure> {
  const related = await db.query<{ id: string; key: string; title: string; status: string; version: number }>(
    `SELECT t.id,s.prefix||'-'||t.number AS key,t.title,t.status,t.version
    FROM tasks t JOIN task_sequences s ON s.organization_id=t.organization_id
    WHERE t.organization_id=$1 AND t.project_id=$2 AND t.archived_at IS NULL AND t.deleted_at IS NULL AND (t.parent_id=$3 OR t.id=$4) ORDER BY t.created_at,t.id`,
    [actor.organizationId, row.project_id, row.id, row.parent_id],
  );
  const items = await db.query<{
    id: string;
    text: string;
    done: boolean;
    position: number;
    assignee_id: string | null;
    due_date: string | null;
  }>(
    "SELECT id,text,done,position,assignee_id,due_date::text FROM task_checklist_items WHERE task_id=$1 ORDER BY position,id",
    [row.id],
  );
  const ids = items.rows.flatMap((i) => (i.assignee_id ? [i.assignee_id] : []));
  const client = db === pool ? undefined : (db as PoolClient);
  const names = await people(actor.organizationId, ids, client);
  const access = await memberAccess(row.project_id, ids, client);
  return TaskStructureSchema.parse({
    taskId: row.id,
    version: row.version,
    completionPolicy: row.completion_policy,
    parent: related.rows.find((t) => t.id === row.parent_id) ?? null,
    children: related.rows.filter((t) => t.id !== row.parent_id),
    checklist: items.rows.map((i) => ({
      id: i.id,
      text: i.text,
      done: i.done,
      position: i.position,
      dueDate: i.due_date,
      assignee: i.assignee_id
        ? {
            id: i.assignee_id,
            name: names.get(i.assignee_id) ?? "Удалённая учётная запись",
            active: access.get(i.assignee_id)?.capabilities.includes("read") ?? false,
          }
        : null,
    })),
  });
}
export async function getTaskStructure(actor: Actor, ref: string) {
  return transaction(async (c) => {
    const locator = Id.safeParse(ref).success
      ? await tasks.findById(c, actor.organizationId, ref)
      : await tasks.findByKey(c, actor.organizationId, parseKey(ref).prefix, parseKey(ref).number);
    if (!locator) throw new DomainError("not_found", 404, "Задача не найдена");
    await c.query("SELECT id FROM tasks WHERE id=$1 AND organization_id=$2 FOR SHARE", [
      locator.id,
      actor.organizationId,
    ]);
    const row = await tasks.findById(c, actor.organizationId, locator.id);
    if (!row) throw new DomainError("not_found", 404, "Задача не найдена");
    await requireProject(actor, row.project_id, "read", c);
    return structure(c, actor, row);
  });
}
export async function editChecklist(actor: Actor, id: string, input: ChecklistCommand) {
  return transaction(async (c) => {
    const locator = await tasks.findById(c, actor.organizationId, id);
    if (!locator) throw new DomainError("not_found", 404, "Задача не найдена");
    await lockProjectTree(c, locator.project_id);
    const row = await tasks.findById(c, actor.organizationId, id, true);
    if (!row) throw new DomainError("not_found", 404, "Задача не найдена");
    const p = input.payload;
    await requireProject(actor, row.project_id, checklistCapabilities(p), c);
    assertTaskWritable(row);
    return idempotent(
      c,
      actor,
      "task.checklist",
      input.commandId,
      { id, ...input },
      TaskStructureSchema,
      async () => {
        assertVersion(row.version, input.expectedVersion);
        const before = await structure(c, actor, row);
        if (
          (p.action === "add" || p.action === "update") &&
          p.assigneeId &&
          (p.action === "add" ||
            before.checklist.find((i) => i.id === p.itemId)?.assignee?.id !== p.assigneeId)
        )
          assertAssignable([p.assigneeId], await memberAccess(row.project_id, [p.assigneeId], c, true));
        if (p.action === "add") {
          if (before.checklist.length >= 200) throw reject("Максимум 200 пунктов чек-листа");
          await c.query(
            "INSERT INTO task_checklist_items(id,task_id,text,position,assignee_id,due_date) VALUES($1,$2,$3,$4,$5,$6)",
            [
              randomUUID(),
              id,
              p.text,
              (before.checklist.at(-1)?.position ?? -1) + 1,
              p.assigneeId ?? null,
              p.dueDate ?? null,
            ],
          );
        } else if (p.action === "reorder") {
          if (
            p.itemIds.length !== before.checklist.length ||
            p.itemIds.some((x) => !before.checklist.some((i) => i.id === x))
          )
            throw reject("Порядок должен включать каждый пункт ровно один раз");
          await c.query(
            "UPDATE task_checklist_items i SET position=u.n-1 FROM unnest($2::uuid[]) WITH ORDINALITY AS u(id,n) WHERE i.task_id=$1 AND i.id=u.id",
            [id, p.itemIds],
          );
        } else {
          const item = before.checklist.find((i) => i.id === p.itemId);
          if (!item) throw new DomainError("not_found", 404, "Пункт не найден");
          if (p.action === "remove")
            await c.query("DELETE FROM task_checklist_items WHERE id=$1 AND task_id=$2", [p.itemId, id]);
          else
            await c.query(
              "UPDATE task_checklist_items SET text=$3,done=$4,assignee_id=$5,due_date=$6 WHERE id=$1 AND task_id=$2",
              [
                p.itemId,
                id,
                p.text ?? item.text,
                p.done ?? item.done,
                p.assigneeId === undefined ? (item.assignee?.id ?? null) : p.assigneeId,
                p.dueDate === undefined ? item.dueDate : p.dueDate,
              ],
            );
        }
        await assertCompletion(c, id, row.status, row.completion_policy);
        if (row.status !== "done") await assertOpenAllowed(c, row.parent_id);
        const updated = await tasks.update(c, row, {});
        const after = await structure(c, actor, updated);
        await c.query(
          "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,'task.checklist_updated',$5,$6,$7)",
          [
            randomUUID(),
            actor.organizationId,
            row.project_id,
            actor.id,
            id,
            JSON.stringify(before),
            JSON.stringify(after),
          ],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "task.checklist_updated",
          objectType: "task",
          objectId: id,
          correlationId: input.commandId,
        });
        await emit(
          c,
          actor,
          {
            eventType: "task.updated",
            aggregateId: id,
            aggregateVersion: updated.version,
            scopeId: row.project_id,
            payload: { taskId: id },
          },
          input.commandId,
        );
        return after;
      },
    );
  });
}
