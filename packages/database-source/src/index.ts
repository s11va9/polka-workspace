import type { PoolClient } from "@polka/db";
import { DomainError } from "@polka/kernel";
// Public database source projection for background exports. ACL remains with its source Page.
export async function exportDatabaseSource(c: PoolClient, organizationId: string, id: string, lock = false) {
  const row = (
    await c.query<{ source_page_id: string; title: string; version: number }>(
      `SELECT source_page_id,title,version FROM databases WHERE id=$1 AND organization_id=$2 AND NOT archived ${lock ? "FOR SHARE" : ""}`,
      [id, organizationId],
    )
  ).rows[0];
  if (!row) throw new DomainError("not_found", 404, "Реестр не найден");
  return row;
}
export async function exportDatabaseProperties(c: PoolClient, id: string) {
  return (
    await c.query<{ id: string; name: string; type: string; options: unknown }>(
      "SELECT id,name,type,options FROM database_properties WHERE database_id=$1 AND NOT archived ORDER BY position,id",
      [id],
    )
  ).rows;
}
export async function exportDatabaseRecords(
  c: PoolClient,
  id: string,
  sourcePageId: string,
  after: string | null,
) {
  return (
    await c.query<{ id: string; data: Record<string, unknown> }>(
      `SELECT r.id,jsonb_build_object(
 'id',r.id,'pageId',r.page_id,'version',r.version,'pageVersion',p.version,'title',p.title,
 'values',COALESCE((SELECT jsonb_object_agg(v.key,v.value) FROM jsonb_each(r.values) v
 JOIN database_properties f ON f.id::text=v.key AND f.database_id=r.database_id AND NOT f.archived),'{}')) AS data
 FROM database_records r JOIN pages p ON p.id=r.page_id JOIN pages s ON s.id=$2
 WHERE r.database_id=$1 AND p.archived_at IS NULL AND p.project_id IS NOT DISTINCT FROM s.project_id
 AND p.owner_id IS NOT DISTINCT FROM s.owner_id AND p.parent_id=s.id
 AND ($3::uuid IS NULL OR r.id>$3) ORDER BY r.id LIMIT 200`,
      [id, sourcePageId, after],
    )
  ).rows;
}
