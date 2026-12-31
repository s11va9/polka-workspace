import type { PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { requireActiveProject } from "../../identity/index.js";
export async function projectReference(actor: Actor, id: string, c: PoolClient) {
  try {
    await requireActiveProject(actor, id, "read", c);
  } catch (e) {
    if (e instanceof DomainError && [403, 404].includes(e.status)) return null;
    throw e;
  }
  const r = await c.query<{ id: string; name: string }>(
    "SELECT id,name FROM projects WHERE id=$1 AND organization_id=$2",
    [id, actor.organizationId],
  );
  const p = r.rows[0];
  return p ? { id: p.id, projectId: p.id, title: p.name, type: "project" as const } : null;
}
