import type { PoolClient } from "@polka/db";
export type LinkRow = {
  id: string;
  source_id: string;
  kind: "related" | "blocks" | "page";
  target_task_id: string | null;
  target_page_id: string | null;
};
export async function links(c: PoolClient, organizationId: string, taskId: string) {
  return (
    await c.query<LinkRow>(
      "SELECT id,source_id,kind,target_task_id,target_page_id FROM task_links WHERE organization_id=$1 AND (source_id=$2 OR target_task_id=$2) ORDER BY created_at,id LIMIT 201",
      [organizationId, taskId],
    )
  ).rows;
}
export async function reaches(c: PoolClient, organizationId: string, start: string, end: string) {
  return Boolean(
    (
      await c.query(
        `WITH RECURSIVE reached(id) AS (SELECT $2::uuid UNION SELECT l.target_task_id FROM task_links l JOIN reached r ON l.source_id=r.id WHERE l.organization_id=$1 AND l.kind='blocks' AND l.target_task_id IS NOT NULL) SELECT 1 FROM reached WHERE id=$3`,
        [organizationId, start, end],
      )
    ).rowCount,
  );
}

export type ScheduleRow = {
  id: string;
  source: {
    id: string;
    projectId: string;
    active: boolean;
    key: string;
    title: string;
    version: number;
    startDate: string | null;
    dueDate: string | null;
    milestone: boolean;
  };
  target: ScheduleRow["source"] | null;
};
// Batch projection stays Task-owned. ACL is checked by the application port before publishing dates.
export async function scheduleLinks(c: PoolClient, organizationId: string, projectId: string, ids: string[]) {
  const endpoint = (t: string, b: string, p: string) =>
    `jsonb_build_object('id',${t}.id,'projectId',${t}.project_id,'active',${t}.archived_at IS NULL AND ${t}.deleted_at IS NULL AND ${b}.archived_at IS NULL AND ${p}.archived_at IS NULL,'key',seq.prefix||'-'||${t}.number,'title',${t}.title,'version',${t}.version,'startDate',${t}.start_date::text,'dueDate',${t}.due_date::text,'milestone',${t}.milestone)`;
  return (
    await c.query<ScheduleRow>(
      `SELECT l.id,${endpoint("s", "sb", "sp")} AS source,
    ${endpoint("t", "tb", "tp")} AS target FROM task_links l
    JOIN tasks s ON s.id=l.source_id JOIN tasks t ON t.id=l.target_task_id
    JOIN task_sequences seq ON seq.organization_id=l.organization_id
    JOIN project_boards sb ON sb.id=s.board_id JOIN project_boards tb ON tb.id=t.board_id
    JOIN projects sp ON sp.id=s.project_id JOIN projects tp ON tp.id=t.project_id
    WHERE l.organization_id=$1 AND l.kind='blocks' AND
      ((s.project_id=$2 AND s.id=ANY($3::uuid[])) OR (t.project_id=$2 AND t.id=ANY($3::uuid[])))
    ORDER BY l.id LIMIT 1001`,
      [organizationId, projectId, ids],
    )
  ).rows;
}
