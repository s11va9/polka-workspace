import { clockViews } from "../infrastructure/systemstickers.repository.js";
import { randomUUID } from "node:crypto";
import { pool, transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  Id,
  ProjectSummarySchema,
  TaskSchema,
  TaskCardSchema,
  type Task,
  type TaskCard,
  type TaskPerson,
  type CreateTask,
  type UpdateTask,
  type FollowTask,
  type DomainEvent,
} from "@polka/contracts";
import {
  requireProject,
  requireActiveProject,
  journal,
  memberAccess,
  readableProjects,
} from "../../identity/index.js";
import { idempotent, emit } from "../../../commands.js";
import { lockProjectTree, assertParent, assertOpenAllowed, assertCompletion } from "./subtasks.use-case.js";
import { setTaskFields, fieldViews } from "./fields.use-case.js";
import { persons } from "./people.js";
import { editTaskLinksWithin } from "./links.use-case.js";
import { pageReference } from "../../documents/index.js";
import * as tasks from "../infrastructure/task.repository.js";
import {
  assertTaskWritable,
  assertDateRange,
  assertMilestone,
  assertVersion,
  assertAssignable,
  assertCanFollow,
  neededCapabilities,
  parseKey,
} from "../domain/task.js";
// F-009: the task card. Every command checks the actor's current rights before its idempotency
// record, holds the task row for the change and writes history, journal and event in its transaction.
type Db = typeof pool | PoolClient;
const LIST_LIMIT = 100;
const summary = (row: tasks.TaskRow, assignees: TaskPerson[]) => ({
  id: row.id,
  boardId: row.board_id,
  columnId: row.column_id,
  boardArchived: row.board_archived,
  cover: row.cover,
  archived: row.archived,
  deleted: row.deleted,
  parentId: row.parent_id,
  completionPolicy: row.completion_policy,
  checklistProgress: { done: row.checklist_done, total: row.checklist_total },
  subtaskProgress: { done: row.child_done, total: row.child_total },
  key: row.key,
  projectId: row.project_id,
  title: row.title,
  status: row.status,
  type: row.type,
  priority: row.priority,
  dueDate: row.due_date,
  startDate: row.start_date,
  milestone: row.milestone,
  assignees,
  version: row.version,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});
export async function views(
  db: Db,
  actor: Actor,
  projectId: string,
  rows: tasks.TaskRow[],
  visibleStickers?: Awaited<ReturnType<typeof fieldViews>>,
): Promise<Task[]> {
  const assignees = await tasks.peopleOf(
    db,
    "task_assignees",
    rows.map((r) => r.id),
  );
  const person = await persons(db, actor, projectId, [...assignees.values()].flat());
  const stickers =
    visibleStickers ??
    (await fieldViews(
      db,
      actor,
      projectId,
      rows.map((r) => r.id),
      true,
    ));
  const clocks = await clockViews(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((row) =>
    TaskSchema.parse({
      ...summary(row, (assignees.get(row.id) ?? []).map(person)),
      stickers: stickers.get(row.id) ?? [],
      clocks: clocks.get(row.id) ?? [],
    }),
  );
}
export async function card(db: Db, actor: Actor, row: tasks.TaskRow): Promise<TaskCard> {
  const [assignees, followers] = await Promise.all([
    tasks.peopleOf(db, "task_assignees", [row.id]),
    tasks.peopleOf(db, "task_followers", [row.id]),
  ]);
  const on = (list: Map<string, string[]>) => list.get(row.id) ?? [];
  const person = await persons(db, actor, row.project_id, [...on(assignees), ...on(followers)]);
  const values = await fieldViews(db, actor, row.project_id, [row.id], false);
  return TaskCardSchema.parse({
    ...summary(row, on(assignees).map(person)),
    clocks: (await clockViews(db, [row.id])).get(row.id) ?? [],
    description: row.description,
    followers: on(followers).map(person),
    createdBy: row.created_by,
    fields: values.get(row.id) ?? [],
  });
}
// History (audit_events, read by F-013), the administrators' journal and the outbox event.
export async function record(
  c: PoolClient,
  actor: Actor,
  commandId: string,
  eventType: DomainEvent["eventType"],
  before: TaskCard | null,
  after: TaskCard,
) {
  await c.query(
    "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    [
      randomUUID(),
      actor.organizationId,
      after.projectId,
      actor.id,
      eventType,
      after.id,
      JSON.stringify(before),
      JSON.stringify(after),
    ],
  );
  await journal(c, {
    organizationId: actor.organizationId,
    actor,
    action: eventType,
    objectType: "task",
    objectId: after.id,
    correlationId: commandId,
  });
  await emit(
    c,
    actor,
    {
      eventType,
      aggregateId: after.id,
      aggregateVersion: after.version,
      scopeId: after.projectId,
      payload: { taskId: after.id },
    },
    commandId,
  );
}
async function find(db: Db, actor: Actor, ref: string) {
  if (Id.safeParse(ref).success) return tasks.findById(db, actor.organizationId, ref);
  const { prefix, number } = parseKey(ref);
  return tasks.findByKey(db, actor.organizationId, prefix, number);
}
const notFound = () => new DomainError("not_found", 404, "Объект не найден");
export async function listTasks(actor: Actor, projectId: string) {
  await requireProject(actor, projectId, "read");
  return views(
    pool,
    actor,
    projectId,
    await tasks.listByProject(pool, actor.organizationId, projectId, LIST_LIMIT),
  );
}
// By UUID or key; a task of a project the actor cannot read does not exist for them.
export async function getTask(actor: Actor, ref: string) {
  return transaction(async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const row = await find(client, actor, ref);
    if (!row) throw notFound();
    await requireProject(actor, row.project_id, "read", client);
    return card(client, actor, row);
  });
}
export async function createTask(actor: Actor, input: CreateTask): Promise<TaskCard> {
  return transaction((c) => createTaskWithin(c, actor, input));
}
// Public factory for atomic template batches. Same canonical policies/history/CID as single create.
// The caller owns commit/rollback and must run the final session guard after all batch waits.
export async function createTaskWithin(c: PoolClient, actor: Actor, input: CreateTask): Promise<TaskCard> {
  const p = input.payload;
  await lockProjectTree(c, p.projectId);
  await requireProject(actor, p.projectId, p.parentId ? ["create", "manage_structure"] : "create", c);
  if (p.sourcePageId) {
    await requireProject(actor, p.projectId, "edit_fields", c);
    if (!(await pageReference(actor, p.sourcePageId, c))) throw notFound();
  }
  const columnId = p.columnId;
  let boardId = p.boardId,
    status: Task["status"] = "todo";
  if (p.parentId && !boardId) {
    const parent = await tasks.findById(c, actor.organizationId, p.parentId);
    boardId = parent?.board_id;
  }
  if (columnId) {
    const dest = await c.query<{ board_id: string; state: Task["status"] }>(
      `SELECT k.board_id,k.state FROM board_columns k JOIN project_boards b ON b.id=k.board_id WHERE k.id=$1 AND k.project_id=$2 AND k.archived_at IS NULL AND b.archived_at IS NULL`,
      [columnId, p.projectId],
    );
    if (!dest.rows[0] || (boardId && dest.rows[0].board_id !== boardId)) throw notFound();
    boardId = dest.rows[0].board_id;
    status = dest.rows[0].state;
  }
  if (boardId) {
    const b = await c.query(
      "SELECT id FROM project_boards WHERE id=$1 AND project_id=$2 AND archived_at IS NULL",
      [boardId, p.projectId],
    );
    if (!b.rows[0]) throw notFound();
  }
  if (status !== "todo") await requireProject(actor, p.projectId, "change_status", c);
  return idempotent(c, actor, "task.create", input.commandId, input, TaskCardSchema, async () => {
    if (p.parentId) await assertParent(c, actor.organizationId, p.projectId, null, p.parentId, status);
    assertDateRange(p.startDate ?? null, p.dueDate ?? null);
    assertMilestone(p.startDate ?? null, p.dueDate ?? null, p.milestone ?? false);
    const assignees = p.assigneeIds ?? [];
    assertAssignable(assignees, await memberAccess(p.projectId, assignees, c, true));
    const row = await tasks.insert(c, {
      id: randomUUID(),
      organizationId: actor.organizationId,
      projectId: p.projectId,
      title: p.title,
      description: p.description ?? null,
      type: p.type ?? "task",
      priority: p.priority ?? "none",
      dueDate: p.dueDate ?? null,
      startDate: p.startDate ?? null,
      milestone: p.milestone ?? false,
      createdBy: actor.id,
      parentId: p.parentId,
      boardId,
      columnId,
      status,
    });
    await tasks.addPeople(c, "task_assignees", row.id, assignees);
    // The author and the assignees follow the task from the start.
    await tasks.addPeople(c, "task_followers", row.id, [actor.id, ...assignees]);
    const created = await card(c, actor, row);
    await record(c, actor, input.commandId, "task.created", null, created);
    if (p.sourcePageId) {
      await editTaskLinksWithin(c, actor, created.id, {
        commandId: randomUUID(),
        expectedVersion: created.version,
        payload: { action: "add", kind: "page", targetId: p.sourcePageId },
      });
      return card(c, actor, (await tasks.findById(c, actor.organizationId, row.id))!);
    }
    return created;
  });
}

export async function updateTask(actor: Actor, id: string, input: UpdateTask) {
  return transaction((c) => updateTaskWithin(c, actor, id, input));
}
// Caller owns commit/rollback and final session guard. Same canonical command as REST.
export async function updateTaskWithin(c: PoolClient, actor: Actor, id: string, input: UpdateTask) {
  const locator = await tasks.findById(c, actor.organizationId, id);
  if (!locator) throw notFound();
  const structural =
    input.payload.parentId !== undefined ||
    input.payload.status !== undefined ||
    input.payload.completionPolicy !== undefined;
  // All writes follow project → board → task ordering; task revisions also invalidate the board.
  await lockProjectTree(c, locator.project_id);
  await c.query(
    "SELECT id FROM project_boards WHERE id=(SELECT board_id FROM tasks WHERE id=$1) FOR UPDATE",
    [id],
  );
  const row = await tasks.findById(c, actor.organizationId, id, true);
  if (!row) throw notFound();
  await requireProject(actor, row.project_id, neededCapabilities(input.payload), c);
  assertTaskWritable(row);
  return idempotent(c, actor, "task.update", input.commandId, { id, ...input }, TaskCardSchema, async () => {
    assertVersion(row.version, input.expectedVersion);
    const nextStatus = input.payload.status ?? row.status;
    if (input.payload.parentId !== undefined)
      await assertParent(c, actor.organizationId, row.project_id, row.id, input.payload.parentId, nextStatus);
    if (nextStatus !== "done" && structural)
      await assertOpenAllowed(
        c,
        input.payload.parentId === undefined ? row.parent_id : input.payload.parentId,
      );
    if (structural)
      await assertCompletion(c, row.id, nextStatus, input.payload.completionPolicy ?? row.completion_policy);
    const before = await card(c, actor, row);
    const { assigneeIds, fields: values, ...change } = input.payload;
    if (assigneeIds) {
      const current = before.assignees.map((a) => a.id);
      const added = assigneeIds.filter((a) => !current.includes(a));
      assertAssignable(added, await memberAccess(row.project_id, added, c, true));
      await tasks.removePeople(
        c,
        "task_assignees",
        id,
        current.filter((a) => !assigneeIds.includes(a)),
      );
      await tasks.addPeople(c, "task_assignees", id, added);
      await tasks.addPeople(c, "task_followers", id, added);
    }
    if (values) await setTaskFields(c, row, values);
    if (change.dueDate === null && change.startDate === undefined) change.startDate = null;
    assertDateRange(
      change.startDate === undefined ? row.start_date : change.startDate,
      change.dueDate === undefined ? row.due_date : change.dueDate,
    );
    if (change.dueDate === null && change.milestone === undefined) change.milestone = false;
    assertMilestone(
      change.startDate === undefined ? row.start_date : change.startDate,
      change.dueDate === undefined ? row.due_date : change.dueDate,
      change.milestone ?? row.milestone,
    );
    const after = await card(c, actor, await tasks.update(c, row, change));
    await record(c, actor, input.commandId, "task.updated", before, after);
    return after;
  });
}

// Following is personal and keeps the task's version; changing someone else's needs edit_fields.
export async function followTask(actor: Actor, id: string, input: FollowTask): Promise<TaskCard> {
  const { userId, following } = input.payload;
  return transaction(async (c) => {
    const row = await tasks.findById(c, actor.organizationId, id, true);
    if (!row) throw notFound();
    await requireActiveProject(actor, row.project_id, userId === actor.id ? "read" : "edit_fields", c);
    assertTaskWritable(row);
    return idempotent(
      c,
      actor,
      "task.follow",
      input.commandId,
      { id, ...input },
      TaskCardSchema,
      async () => {
        if (following) assertCanFollow((await memberAccess(row.project_id, [userId], c, true)).get(userId));
        const before = await card(c, actor, row);
        const changed = following
          ? await tasks.addPeople(c, "task_followers", id, [userId])
          : await tasks.removePeople(c, "task_followers", id, [userId]);
        if (changed) {
          await c.query(
            "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,'task.followers_updated',$5,$6,$7)",
            [
              randomUUID(),
              actor.organizationId,
              row.project_id,
              actor.id,
              id,
              JSON.stringify(before),
              JSON.stringify(await card(c, actor, row)),
            ],
          );
          await journal(c, {
            organizationId: actor.organizationId,
            actor,
            action: following ? "task.follower_added" : "task.follower_removed",
            objectType: "task",
            objectId: id,
            targetUserId: userId,
            correlationId: input.commandId,
          });
          await emit(
            c,
            actor,
            {
              eventType: "task.updated",
              aggregateId: id,
              aggregateVersion: row.version,
              scopeId: row.project_id,
              payload: { taskId: id },
            },
            input.commandId,
          );
        }
        return card(c, actor, row);
      },
    );
  });
}
// Port for other modules (workspace shelf): task counts of projects the caller has already checked.
export async function countTasks(organizationId: string, projectIds: string[]) {
  return tasks.countByProject(pool, organizationId, projectIds);
}
// Public read port for the project overview. The regular sidebar only fetches counts.
export async function projectTaskSummaries(actor: Actor) {
  return transaction(async (c) => {
    const ids = [...(await readableProjects(actor, c)).keys()];
    if (!ids.length) return [];
    const result = await c.query(
      `SELECT t.project_id AS "projectId", count(*)::int AS total,
        (count(*) FILTER (WHERE t.status='done'))::int AS completed,
        (count(*) FILTER (WHERE t.status='doing'))::int AS "inProgress",
        (count(*) FILTER (WHERE t.due_date IS NULL))::int AS undated,
        min(t.start_date)::text AS "firstStart", max(t.due_date)::text AS "lastDue",
        (min(t.due_date) FILTER (WHERE t.status<>'done'))::text AS "firstOpenDue"
       FROM tasks t JOIN project_boards b ON b.id=t.board_id
       JOIN projects p ON p.id=t.project_id
       WHERE t.organization_id=$1 AND t.project_id=ANY($2::uuid[]) AND p.archived_at IS NULL
         AND b.archived_at IS NULL AND t.archived_at IS NULL AND t.deleted_at IS NULL
       GROUP BY t.project_id`,
      [actor.organizationId, ids],
    );
    return result.rows.map((row) => ProjectSummarySchema.parse(row));
  });
}
