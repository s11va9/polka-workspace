import type { PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { requirePage } from "@polka/identity-port";
// Public file application port for new editor references, never a raw object-storage capability.
export async function requirePageAttachment(c: PoolClient, actor: Actor, pageId: string, id: string) {
  await requirePage(actor, pageId, "attach", c);
  const row = (
    await c.query(
      "SELECT content_type FROM uploads WHERE id=$1 AND organization_id=$2 AND page_id=$3 AND state='available' FOR SHARE",
      [id, actor.organizationId, pageId],
    )
  ).rows[0];
  if (!row) throw new DomainError("not_found", 404, "Вложение недоступно");
  return row as { content_type: string };
}
