import { pool, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { requireActiveProject, requirePage } from "../../identity/index.js";
import type { LinkedTarget } from "@polka/contracts";
// Public metadata port. Callers never access the documents repository or content directly.
export async function pageReference(actor: Actor, id: string, c: PoolClient): Promise<LinkedTarget | null> {
  const r = await c.query<{ id: string; project_id: string | null; title: string }>(
    "SELECT id,project_id,title FROM pages WHERE id=$1 AND organization_id=$2 AND archived_at IS NULL",
    [id, actor.organizationId],
  );
  const row = r.rows[0];
  if (!row) return null;
  try {
    await requirePage(actor, id, "read", c);
    if (row.project_id) await requireActiveProject(actor, row.project_id, "read", c);
  } catch (e) {
    if (e instanceof DomainError && [403, 404].includes(e.status)) return null;
    throw e;
  }
  return { id: row.id, projectId: row.project_id, title: row.title, type: "page" };
}
export async function listPageReferences(actor: Actor, projectId: string, cursor?: string, term?: string) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await requireActiveProject(actor, projectId, "read", c);
    const r = await c.query<{ id: string; title: string }>(
      `SELECT p.id,p.title FROM pages p WHERE p.organization_id=$1 AND p.project_id=$2 AND p.archived_at IS NULL
       AND ($3::uuid IS NULL OR (p.title,p.id) > (SELECT anchor.title,anchor.id FROM pages anchor WHERE anchor.id=$3 AND anchor.organization_id=$1 AND anchor.project_id=$2))
       AND ($4::text IS NULL OR strpos(lower(p.title),lower($4))>0)
       ORDER BY p.title,p.id LIMIT 100`,
      [actor.organizationId, projectId, cursor ?? null, term ?? null],
    );
    await c.query("COMMIT");
    return r.rows.map((row) => ({ id: row.id, projectId, title: row.title, type: "page" as const }));
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
