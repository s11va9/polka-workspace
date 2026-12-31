import type { PoolClient } from "@polka/db";
import { WorkTemplateCardSchema } from "@polka/contracts";
export type Row = {
  id: string;
  organization_id: string;
  project_id: string;
  source_task_id: string | null;
  kind: "task" | "project";
  name: string;
  version: number;
  revision_id: string;
  created_by: string;
  created_at: Date;
  archived_at: Date | null;
  task_count: number;
};
export const projection =
  "t.*,(SELECT jsonb_array_length(r.snapshot->'tasks') FROM work_template_revisions r WHERE r.id=t.revision_id) AS task_count";
export function card(r: Row, canManage = false, canUse = false) {
  return WorkTemplateCardSchema.parse({
    id: r.id,
    revisionId: r.revision_id,
    projectId: r.project_id,
    sourceTaskId: r.source_task_id,
    canManage,
    canUse,
    kind: r.kind,
    name: r.name,
    version: r.version,
    archived: !!r.archived_at,
    createdAt: r.created_at.toISOString(),
    taskCount: r.task_count,
  });
}
export async function find(c: PoolClient, org: string, id: string, lock = false) {
  return (
    await c.query<Row>(
      `SELECT ${projection} FROM work_templates t WHERE t.id=$1 AND t.organization_id=$2 ${lock ? "FOR UPDATE OF t" : ""}`,
      [id, org],
    )
  ).rows[0];
}
