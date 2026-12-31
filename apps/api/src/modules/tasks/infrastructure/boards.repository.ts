import type { PoolClient } from "@polka/db";
import { BoardSchema, ColumnSchema } from "@polka/contracts";
export async function boards(c: PoolClient, project: string) {
  const r = await c.query(
    `SELECT b.id,b.project_id AS "projectId",b.name,b.position,b.version,b.archived_at IS NOT NULL AS archived,
 (SELECT count(*)::int FROM tasks t WHERE t.board_id=b.id AND t.archived_at IS NULL AND t.deleted_at IS NULL) AS "taskCount" FROM project_boards b WHERE b.project_id=$1 ORDER BY b.position,b.id`,
    [project],
  );
  return r.rows.map((x) => BoardSchema.parse(x));
}
export async function board(c: PoolClient, id: string, project: string, lock = false) {
  const r = await c.query(
    `SELECT id,project_id AS "projectId",name,position,version,archived_at IS NOT NULL AS archived,0 AS "taskCount" FROM project_boards WHERE id=$1 AND project_id=$2 ${lock ? "FOR UPDATE" : ""}`,
    [id, project],
  );
  return r.rows[0] ? BoardSchema.parse(r.rows[0]) : undefined;
}
export async function columns(c: PoolClient, id: string) {
  const r = await c.query(
    `SELECT id,board_id AS "boardId",name,position,state,tone,version,archived_at IS NOT NULL AS archived FROM board_columns WHERE board_id=$1 ORDER BY position,id`,
    [id],
  );
  return r.rows.map((x) => ColumnSchema.parse(x));
}
export async function stats(c: PoolClient, boardId: string) {
  return (
    await c.query<{ column_id: string; total: number; checklist_done: number; checklist_total: number }>(
      `SELECT t.column_id,count(*)::int AS total,COALESCE(sum(i.done),0)::int AS checklist_done,COALESCE(sum(i.total),0)::int AS checklist_total FROM tasks t LEFT JOIN LATERAL(SELECT count(*)::int AS total,count(*) FILTER(WHERE done)::int AS done FROM task_checklist_items WHERE task_id=t.id)i ON true WHERE t.board_id=$1 AND t.archived_at IS NULL AND t.deleted_at IS NULL GROUP BY t.column_id`,
      [boardId],
    )
  ).rows;
}
