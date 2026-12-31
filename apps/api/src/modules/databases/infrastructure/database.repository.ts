import type { PoolClient } from "@polka/db";
import type { DatabaseProperty, DatabaseValues } from "@polka/contracts";
export type DatabaseRow = {
  id: string;
  organization_id: string;
  source_page_id: string;
  title: string;
  version: number;
  archived: boolean;
};
export type RecordRow = {
  id: string;
  database_id: string;
  page_id: string;
  version: number;
  values: DatabaseValues;
  title: string;
  page_version: number;
  archived: boolean;
};
export async function find(c: PoolClient, org: string, id: string, write = false) {
  return (
    await c.query<DatabaseRow>(
      `SELECT * FROM databases WHERE id=$1 AND organization_id=$2 FOR ${write ? "UPDATE" : "SHARE"}`,
      [id, org],
    )
  ).rows[0];
}
export async function fields(c: PoolClient, id: string): Promise<DatabaseProperty[]> {
  return (
    await c.query<DatabaseProperty>(
      `SELECT p.id,p.name,p.type,p.position,p.archived,p.options,(SELECT count(*)::int FROM database_records r WHERE r.database_id=p.database_id AND r.values ? p.id::text AND r.values->p.id::text<>'null'::jsonb) AS "affectedRecords" FROM database_properties p WHERE database_id=$1 ORDER BY position,id`,
      [id],
    )
  ).rows;
}
export const recordProjection = `SELECT r.id,r.database_id,r.page_id,r.version,r.values,p.title,p.version AS page_version,p.archived_at IS NOT NULL AS archived FROM database_records r JOIN pages p ON p.id=r.page_id`;
export async function record(c: PoolClient, db: string, id: string, write = false) {
  return (
    await c.query<RecordRow>(
      recordProjection + ` WHERE r.database_id=$1 AND r.id=$2 ${write ? "FOR UPDATE OF r" : ""}`,
      [db, id],
    )
  ).rows[0];
}
