import type { PoolClient } from "@polka/db";
import { DomainError } from "@polka/kernel";
// Metadata projection owned by documents, shared with background readers. No bypass of requirePage.
export async function exportPageSource(c: PoolClient, organizationId: string, id: string) {
  const row = (
    await c.query<{
      id: string;
      title: string;
      version: number;
      project_id: string | null;
      owner_id: string | null;
    }>(
      "SELECT id,title,version,project_id,owner_id FROM pages WHERE id=$1 AND organization_id=$2 AND archived_at IS NULL",
      [id, organizationId],
    )
  ).rows[0];
  if (!row) throw new DomainError("not_found", 404, "Страница не найдена");
  return row;
}
