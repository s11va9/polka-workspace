import type { PoolClient } from "@polka/db";
import type { Actor } from "@polka/kernel";
import { PageCardSchema } from "@polka/contracts";
import type { ProjectAccess } from "@polka/identity-port";
export type PageRow = {
  id: string;
  organization_id: string;
  project_id: string | null;
  owner_id: string | null;
  parent_id: string | null;
  title: string;
  icon: string;
  cover: string;
  version: number;
  position: string;
  archived_at: Date | null;
  archive_group: string | null;
  updated_at: Date;
  has_children: boolean;
};
export const pageProjection = `SELECT p.*,EXISTS(SELECT 1 FROM pages child WHERE child.parent_id=p.id AND child.archived_at IS NULL) AS has_children FROM pages p`;
export async function findPage(c: PoolClient, actor: Actor, id: string) {
  return (
    await c.query<PageRow>(pageProjection + " WHERE p.id=$1 AND p.organization_id=$2", [
      id,
      actor.organizationId,
    ])
  ).rows[0];
}
export function pageCard(row: PageRow, access: ProjectAccess) {
  return PageCardSchema.parse({
    id: row.id,
    projectId: row.project_id,
    ownerId: row.owner_id,
    parentId: row.parent_id,
    title: row.title,
    icon: row.icon,
    cover: row.cover,
    version: row.version,
    archived: !!row.archived_at,
    hasChildren: row.has_children,
    canEdit: access.capabilities.includes("edit_fields"),
    canAttach: access.capabilities.includes("attach"),
    canMove: access.capabilities.includes("manage_structure"),
    canCreate: access.capabilities.includes("create"),
    canExport: access.capabilities.includes("export"),
    updatedAt: row.updated_at.toISOString(),
  });
}
export async function descendants(c: PoolClient, id: string) {
  return (
    await c.query<{ id: string; depth: number }>(
      `WITH RECURSIVE subtree(id,depth) AS(SELECT id,1 FROM pages WHERE id=$1 UNION ALL SELECT p.id,s.depth+1 FROM pages p JOIN subtree s ON p.parent_id=s.id WHERE s.depth<=16) SELECT * FROM subtree ORDER BY id LIMIT 1001`,
      [id],
    )
  ).rows;
}
export async function parentDepth(c: PoolClient, id: string | null) {
  if (!id) return 0;
  return (
    await c.query<{ n: number }>(
      `WITH RECURSIVE ancestors(id,parent_id,depth) AS(SELECT id,parent_id,1 FROM pages WHERE id=$1 UNION ALL SELECT p.id,p.parent_id,a.depth+1 FROM ancestors a JOIN pages p ON p.id=a.parent_id WHERE a.depth<=16) SELECT coalesce(max(depth),0)::int AS n FROM ancestors`,
      [id],
    )
  ).rows[0]!.n;
}
export async function lastPosition(
  c: PoolClient,
  actor: Actor,
  projectId: string | null,
  parentId: string | null,
) {
  return (
    Number(
      (
        await c.query<{ position: string }>(
          "SELECT coalesce(max(position),0)::text AS position FROM pages WHERE organization_id=$1 AND project_id IS NOT DISTINCT FROM $2::uuid AND owner_id IS NOT DISTINCT FROM $3::uuid AND parent_id IS NOT DISTINCT FROM $4::uuid",
          [actor.organizationId, projectId, projectId ? null : actor.id, parentId],
        )
      ).rows[0]!.position,
    ) + 1024
  );
}
