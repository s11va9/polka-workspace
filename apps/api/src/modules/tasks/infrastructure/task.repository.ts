import type { pool, PoolClient } from "@polka/db";
import type { RichDocument, TaskPriority, TaskStatus, TaskType, z } from "@polka/contracts";
// SQL of the tasks module's own tables (infrastructure/schema.ts). Dates travel as text: a due date is
// a calendar day, never converted through a time zone; the key is built from the organization prefix.
type Db = typeof pool | PoolClient;
// SQL NULL, never the JSON value null: the column check accepts a document or nothing.
const json = (value: RichDocument | null) => (value === null ? null : JSON.stringify(value));
export type TaskRow = {
  id: string;
  organization_id: string;
  project_id: string;
  key: string;
  board_id: string;
  column_id: string;
  board_rank: string;
  board_archived: boolean;
  cover: string | null;
  title: string;
  description: RichDocument | null;
  status: z.infer<typeof TaskStatus>;
  type: z.infer<typeof TaskType>;
  priority: z.infer<typeof TaskPriority>;
  due_date: string | null;
  start_date: string | null;
  milestone: boolean;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
  version: number;
  archived: boolean;
  deleted: boolean;
  archive_group: string | null;
  delete_group: string | null;
  parent_id: string | null;
  completion_policy: "block" | "allow_open";
  checklist_total: number;
  checklist_done: number;
  child_total: number;
  child_done: number;
};
export const columns = (description: boolean) =>
  `t.id,t.organization_id,t.project_id,t.board_id,t.column_id,t.board_rank,t.cover,(SELECT archived_at IS NOT NULL FROM project_boards WHERE id=t.board_id) AS board_archived,s.prefix||'-'||t.number AS key,t.title,${description ? "t.description" : "NULL AS description"},t.status,t.type,t.priority,t.due_date::text AS due_date,t.start_date::text AS start_date,t.milestone,t.created_by,t.created_at,t.updated_at,t.version,t.parent_id,t.completion_policy,t.archived_at IS NOT NULL AS archived,t.deleted_at IS NOT NULL AS deleted,t.archive_group,t.delete_group,
  (SELECT count(*)::int FROM task_checklist_items i WHERE i.task_id=t.id) AS checklist_total,
  (SELECT count(*)::int FROM task_checklist_items i WHERE i.task_id=t.id AND i.done) AS checklist_done,
  (SELECT count(*)::int FROM tasks x WHERE x.archived_at IS NULL AND x.deleted_at IS NULL AND x.parent_id=t.id) AS child_total,
  (SELECT count(*)::int FROM tasks x WHERE x.archived_at IS NULL AND x.deleted_at IS NULL AND x.parent_id=t.id AND x.status='done') AS child_done`;
export const from = "FROM tasks t JOIN task_sequences s ON s.organization_id=t.organization_id";
export async function findById(
  db: Db,
  organizationId: string,
  id: string,
  lock = false,
  includeDeleted = false,
) {
  const r = await db.query<TaskRow>(
    `SELECT ${columns(true)} ${from} WHERE t.id=$1 AND t.organization_id=$2 ${includeDeleted ? "" : "AND t.deleted_at IS NULL"} ${lock ? "FOR UPDATE OF t" : ""}`,
    [id, organizationId],
  );
  return r.rows[0];
}
export async function findByKey(
  db: Db,
  organizationId: string,
  prefix: string,
  number: number,
  includeDeleted = false,
) {
  const r = await db.query<TaskRow>(
    `SELECT ${columns(true)} ${from} WHERE t.organization_id=$1 AND s.prefix=$2 AND t.number=$3 ${includeDeleted ? "" : "AND t.deleted_at IS NULL"}`,
    [organizationId, prefix, number],
  );
  return r.rows[0];
}
// Lists carry no description.
export async function listByProject(db: Db, organizationId: string, projectId: string, limit: number) {
  const r = await db.query<TaskRow>(
    `SELECT ${columns(false)} ${from} WHERE t.project_id=$1 AND t.organization_id=$2 AND t.archived_at IS NULL AND t.deleted_at IS NULL AND EXISTS(SELECT 1 FROM project_boards b WHERE b.id=t.board_id AND b.archived_at IS NULL) ORDER BY t.updated_at DESC,t.id LIMIT $3`,
    [projectId, organizationId, limit],
  );
  return r.rows;
}
export type NewTask = {
  id: string;
  organizationId: string;
  projectId: string;
  title: string;
  description: RichDocument | null;
  type: string;
  priority: string;
  dueDate: string | null;
  startDate?: string | null | undefined;
  milestone?: boolean | undefined;
  createdBy: string;
  parentId?: string | undefined;
  boardId?: string | undefined;
  columnId?: string | undefined;
  status?: string | undefined;
};
export async function insert(c: PoolClient, task: NewTask) {
  await c.query(
    "INSERT INTO tasks(id,organization_id,project_id,title,description,type,priority,due_date,created_by,parent_id,board_id,column_id,status,start_date,milestone) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)",
    [
      task.id,
      task.organizationId,
      task.projectId,
      task.title,
      json(task.description),
      task.type,
      task.priority,
      task.dueDate,
      task.createdBy,
      task.parentId ?? null,
      task.boardId ?? null,
      task.columnId ?? null,
      task.status ?? "todo",
      task.startDate ?? null,
      task.milestone ?? false,
    ],
  );
  return (await findById(c, task.organizationId, task.id))!;
}
export type TaskChange = {
  cover?: string | null | undefined;
  title?: string | undefined;
  description?: RichDocument | null | undefined;
  type?: string | undefined;
  priority?: string | undefined;
  dueDate?: string | null | undefined;
  startDate?: string | null | undefined;
  milestone?: boolean | undefined;
  status?: string | undefined;
  parentId?: string | null | undefined;
  completionPolicy?: "block" | "allow_open" | undefined;
};
// One new version per change, whatever fields it touches.
export async function update(c: PoolClient, row: TaskRow, change: TaskChange) {
  await c.query(
    "UPDATE tasks SET title=$2,description=$3,type=$4,priority=$5,due_date=$6,status=$7,parent_id=$8,completion_policy=$9,cover=$10,start_date=$11,milestone=$12,version=version+1,updated_at=now() WHERE id=$1",
    [
      row.id,
      change.title ?? row.title,
      json(change.description === undefined ? row.description : change.description),
      change.type ?? row.type,
      change.priority ?? row.priority,
      change.dueDate === undefined ? row.due_date : change.dueDate,
      change.status ?? row.status,
      change.parentId === undefined ? row.parent_id : change.parentId,
      change.completionPolicy ?? row.completion_policy,
      change.cover === undefined ? row.cover : change.cover,
      change.startDate === undefined ? row.start_date : change.startDate,
      change.milestone ?? row.milestone,
    ],
  );
  return (await findById(c, row.organization_id, row.id))!;
}
type People = "task_assignees" | "task_followers";
export async function peopleOf(db: Db, table: People, taskIds: readonly string[]) {
  const r = await db.query<{ task_id: string; user_id: string }>(
    `SELECT task_id,user_id FROM ${table} WHERE task_id=ANY($1::uuid[]) ORDER BY added_at,user_id`,
    [taskIds],
  );
  const result = new Map<string, string[]>(taskIds.map((id) => [id, []]));
  for (const row of r.rows) result.get(row.task_id)?.push(row.user_id);
  return result;
}
// Both return how many people were actually added or removed.
export async function addPeople(c: PoolClient, table: People, taskId: string, userIds: readonly string[]) {
  if (!userIds.length) return 0;
  const r = await c.query(
    `INSERT INTO ${table}(task_id,user_id) SELECT $1,unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
    [taskId, userIds],
  );
  return r.rowCount ?? 0;
}
export async function removePeople(c: PoolClient, table: People, taskId: string, userIds: readonly string[]) {
  if (!userIds.length) return 0;
  const r = await c.query(`DELETE FROM ${table} WHERE task_id=$1 AND user_id=ANY($2::uuid[])`, [
    taskId,
    userIds,
  ]);
  return r.rowCount ?? 0;
}
export async function countByProject(db: Db, organizationId: string, projectIds: readonly string[]) {
  const r = await db.query<{ project_id: string; count: number }>(
    "SELECT project_id,count(*)::int AS count FROM tasks WHERE organization_id=$1 AND project_id=ANY($2::uuid[]) AND archived_at IS NULL AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM project_boards b WHERE b.id=tasks.board_id AND b.archived_at IS NULL) GROUP BY project_id",
    [organizationId, projectIds],
  );
  return new Map(r.rows.map((row) => [row.project_id, row.count]));
}

export async function listRecovery(
  db: Db,
  organizationId: string,
  projectId: string,
  wanted: "archived" | "deleted",
  cursor?: string,
) {
  return (
    await db.query<TaskRow>(
      `SELECT ${columns(false)} ${from} WHERE t.organization_id=$1 AND t.project_id=$2 AND ${wanted === "deleted" ? "t.deleted_at IS NOT NULL" : "t.archived_at IS NOT NULL AND t.deleted_at IS NULL"} AND ($3::uuid IS NULL OR EXISTS (
        SELECT 1 FROM tasks anchor WHERE anchor.id=$3 AND anchor.organization_id=$1 AND anchor.project_id=$2
          AND (t.updated_at<anchor.updated_at OR (t.updated_at=anchor.updated_at AND t.id>anchor.id))
      )) ORDER BY t.updated_at DESC,t.id LIMIT 100`,
      [organizationId, projectId, cursor ?? null],
    )
  ).rows;
}

// Jump to a deep card without loading all preceding pages. The cursor is exclusive.
export async function focusCursor(db: Db, organizationId: string, boardId: string, taskId: string) {
  const result = await db.query<{ id: string; column_id: string; board_rank: string }>(
    `SELECT p.id,p.column_id,p.board_rank FROM tasks t JOIN tasks p
       ON p.board_id=t.board_id AND p.column_id=t.column_id AND p.organization_id=t.organization_id
     WHERE t.organization_id=$1 AND t.board_id=$2 AND t.id=$3
       AND t.archived_at IS NULL AND t.deleted_at IS NULL
       AND p.archived_at IS NULL AND p.deleted_at IS NULL
       AND (p.board_rank,p.id)<(t.board_rank,t.id)
     ORDER BY p.board_rank DESC,p.id DESC LIMIT 1 OFFSET 5`,
    [organizationId, boardId, taskId],
  );
  return result.rows[0];
}
export async function listByColumns(
  db: Db,
  organizationId: string,
  boardId: string,
  columnIds: string[],
  limit: number,
  cursor?: string,
  rank?: string,
  backwards = false,
) {
  const direction = backwards ? "DESC" : "ASC";
  const rows = await db.query<TaskRow>(
    `SELECT page.* FROM unnest($3::uuid[]) AS active(column_id) CROSS JOIN LATERAL (
       SELECT ${columns(false)} ${from}
       WHERE t.organization_id=$1 AND t.board_id=$2 AND t.column_id=active.column_id
         AND t.archived_at IS NULL AND t.deleted_at IS NULL
         AND ($5::numeric IS NULL OR (t.board_rank,t.id)${backwards ? "<" : ">"}($5::numeric,$6::uuid))
       ORDER BY t.board_rank ${direction},t.id ${direction} LIMIT $4
     ) page ORDER BY page.column_id,page.board_rank,page.id`,
    [organizationId, boardId, columnIds, limit, rank ?? null, cursor ?? null],
  );
  const groups = new Map(columnIds.map((id) => [id, [] as TaskRow[]]));
  for (const row of rows.rows) groups.get(row.column_id)!.push(row);
  return columnIds.map((id) => groups.get(id)!);
}

// Historical-readable Task sources, after the application port's current project guard.
// Archive does not revoke read; soft deletion does. This policy belongs to Tasks.
export const readableTaskSourcesSQL = `SELECT t.id,t.project_id,t.organization_id,t.title,s.prefix||'-'||t.number AS key
 FROM tasks t JOIN task_sequences s ON s.organization_id=t.organization_id
 WHERE t.organization_id=$1 AND t.project_id=$2 AND t.deleted_at IS NULL`;
