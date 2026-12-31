import type { pool, PoolClient } from "@polka/db";
import type { FieldOption, FieldType, FieldValue } from "@polka/contracts";
// F-011: field definitions of a project and the values on its tasks.
type Db = typeof pool | PoolClient;
export type FieldRow = {
  id: string;
  organization_id: string;
  project_id: string;
  name: string;
  type: FieldType;
  options: FieldOption[];
  show_on_card: boolean;
  position: number;
  archived: boolean;
  version: number;
};
const columns =
  "id,organization_id,project_id,name,type,options,show_on_card,position,archived_at IS NOT NULL AS archived,version";
export async function list(db: Db, organizationId: string, projectId: string, lock = false) {
  const r = await db.query<FieldRow>(
    `SELECT ${columns} FROM task_field_definitions WHERE project_id=$1 AND organization_id=$2 ORDER BY position,id ${lock ? "FOR UPDATE" : ""}`,
    [projectId, organizationId],
  );
  return r.rows;
}
export async function find(db: Db, organizationId: string, projectId: string, id: string, lock = false) {
  const r = await db.query<FieldRow>(
    `SELECT ${columns} FROM task_field_definitions WHERE id=$1 AND project_id=$2 AND organization_id=$3 ${lock ? "FOR UPDATE" : ""}`,
    [id, projectId, organizationId],
  );
  return r.rows[0];
}
// Fields a value change refers to, share-locked: archiving a field or an option waits for the change,
// or the change sees the archive.
export async function findForValues(c: PoolClient, projectId: string, ids: readonly string[]) {
  const r = await c.query<FieldRow>(
    `SELECT ${columns} FROM task_field_definitions WHERE project_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE`,
    [projectId, ids],
  );
  return r.rows;
}
export async function nameTaken(c: PoolClient, projectId: string, name: string, except: string | null) {
  const r = await c.query(
    "SELECT 1 FROM task_field_definitions WHERE project_id=$1 AND archived_at IS NULL AND lower(name)=lower($2) AND ($3::uuid IS NULL OR id<>$3)",
    [projectId, name, except],
  );
  return Boolean(r.rowCount);
}
export async function counts(c: PoolClient, projectId: string) {
  const r = await c.query<{ active: number; total: number }>(
    "SELECT count(*) FILTER (WHERE archived_at IS NULL)::int AS active,count(*)::int AS total FROM task_field_definitions WHERE project_id=$1",
    [projectId],
  );
  return r.rows[0] ?? { active: 0, total: 0 };
}
export type NewField = {
  id: string;
  organizationId: string;
  projectId: string;
  name: string;
  type: FieldType;
  options: FieldOption[];
  showOnCard: boolean;
  createdBy: string;
};
export async function insert(c: PoolClient, field: NewField) {
  await c.query(
    `INSERT INTO task_field_definitions(id,organization_id,project_id,name,type,options,show_on_card,position,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,(SELECT coalesce(max(position)+1,0) FROM task_field_definitions WHERE project_id=$3),$8)`,
    [
      field.id,
      field.organizationId,
      field.projectId,
      field.name,
      field.type,
      JSON.stringify(field.options),
      field.showOnCard,
      field.createdBy,
    ],
  );
  return (await find(c, field.organizationId, field.projectId, field.id))!;
}
export type FieldChange = {
  name: string;
  showOnCard: boolean;
  archived: boolean;
  options: FieldOption[];
};
// One new version per change, whatever it touches.
export async function update(c: PoolClient, row: FieldRow, change: FieldChange) {
  await c.query(
    `UPDATE task_field_definitions SET name=$2,show_on_card=$3,options=$4,
       archived_at=CASE WHEN $5::boolean THEN coalesce(archived_at,now()) END,version=version+1,updated_at=now()
     WHERE id=$1`,
    [row.id, change.name, change.showOnCard, JSON.stringify(change.options), change.archived],
  );
  return (await find(c, row.organization_id, row.project_id, row.id))!;
}
export async function reorder(c: PoolClient, projectId: string, ids: readonly string[]) {
  await c.query(
    "UPDATE task_field_definitions d SET position=u.n-1 FROM unnest($2::uuid[]) WITH ORDINALITY AS u(id,n) WHERE d.project_id=$1 AND d.id=u.id",
    [projectId, ids],
  );
}
// Raises the project's field schema version; the first change of a project starts it at 1.
export async function bumpSchema(c: PoolClient, organizationId: string, projectId: string) {
  const r = await c.query<{ version: number }>(
    `INSERT INTO task_field_schemas(project_id,organization_id,version) VALUES($1,$2,1)
     ON CONFLICT (project_id) DO UPDATE SET version=task_field_schemas.version+1 RETURNING version`,
    [projectId, organizationId],
  );
  return r.rows[0]!.version;
}
export type ValueRow = { task_id: string; field_id: string; type: FieldType; value: FieldValue };
// Stored values of tasks in the order of their fields. Stickers: only active fields shown on cards.
export async function valuesOf(db: Db, taskIds: readonly string[], stickersOnly: boolean) {
  if (!taskIds.length) return [];
  const r = await db.query<ValueRow>(
    `SELECT v.task_id,v.field_id,d.type,v.value FROM task_field_values v JOIN task_field_definitions d ON d.id=v.field_id
     WHERE v.task_id=ANY($1::uuid[]) ${stickersOnly ? "AND d.show_on_card AND d.archived_at IS NULL" : ""}
     ORDER BY d.position,d.id`,
    [taskIds],
  );
  return r.rows;
}
export async function setValue(
  c: PoolClient,
  projectId: string,
  taskId: string,
  fieldId: string,
  value: FieldValue | null,
) {
  if (value === null)
    await c.query("DELETE FROM task_field_values WHERE task_id=$1 AND field_id=$2", [taskId, fieldId]);
  else
    await c.query(
      `INSERT INTO task_field_values(project_id,task_id,field_id,value) VALUES($1,$2,$3,$4)
       ON CONFLICT (task_id,field_id) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`,
      [projectId, taskId, fieldId, JSON.stringify(value)],
    );
}

export async function listScopes(db: Db, organizationId: string, projectIds: readonly string[]) {
  return (
    await db.query<FieldRow>(
      `SELECT ${columns} FROM task_field_definitions WHERE organization_id=$1 AND project_id=ANY($2::uuid[]) ORDER BY project_id,position,id`,
      [organizationId, projectIds],
    )
  ).rows;
}
