import { pool, transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import type { Capability } from "@polka/contracts";
import { lockActor, lockSession, requireProject, memberAccess, type ProjectAccess } from "./index.js";
export const PAGE_SCOPE_CHANGED_CHANNEL = "polka_page_scope_changed";
// Shared source guard for REST references, personal lists and collaborative reads/persistence.
export async function requirePage(
  actor: Actor,
  pageId: string,
  needed: Capability | readonly Capability[],
  client?: PoolClient,
  allowArchived = false,
): Promise<ProjectAccess> {
  if (!client) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const access = await requirePage(actor, pageId, needed, c, allowArchived);
      await c.query("COMMIT");
      return access;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  const current = await lockActor(client, actor);
  const row = (
    await client.query<{ project_id: string | null; owner_id: string | null; archived_at: Date | null }>(
      "SELECT project_id,owner_id,archived_at FROM pages WHERE id=$1 AND organization_id=$2 FOR SHARE",
      [pageId, actor.organizationId],
    )
  ).rows[0];
  if (!row || (row.archived_at && !allowArchived))
    throw new DomainError("not_found", 404, "Страница не найдена");
  if (row.project_id) {
    // Keep project archive state stable through the guarded write; take the parent lock before
    // memberships, matching archive/role commands and the recipient batch lock order.
    await client.query("SELECT id FROM projects WHERE id=$1 AND organization_id=$2 FOR SHARE", [
      row.project_id,
      actor.organizationId,
    ]);
    const access = await requireProject(current, row.project_id, needed, client);
    await lockSession(client, actor);
    return access;
  }
  if (row.owner_id !== actor.id || current.accountType !== "internal")
    throw new DomainError("not_found", 404, "Страница не найдена");
  const access: ProjectAccess = {
    role: "manager",
    capabilities: ["read", "create", "edit_fields", "manage_structure", "comment", "attach", "export"],
  };
  for (const capability of typeof needed === "string" ? [needed] : needed)
    if (!access.capabilities.includes(capability))
      throw new DomainError("forbidden", 403, "Недостаточно прав");
  await lockSession(client, actor);
  return access;
}

// Already-authenticated websocket actors only. No permission cache: each call locks the current
// accounts/source/memberships and checks sessions with a fresh snapshot AFTER any logout wait.
// Results retain input order, including multiple sockets with different expiry/session snapshots.
export const PAGE_READER_BATCH_LIMIT = 1000;
export async function pageReaders(
  actors: readonly Actor[],
  pageId: string | readonly string[],
  client?: PoolClient,
): Promise<(ProjectAccess | null)[]> {
  if (actors.length > PAGE_READER_BATCH_LIMIT) throw new Error("page_reader_batch_too_large");
  if (typeof pageId !== "string" && pageId.length !== actors.length)
    throw new Error("page_reader_batch_mismatch");
  if (!actors.length) return [];
  if (!client) return transaction((c) => pageReaders(actors, pageId, c));
  const ids = [...new Set(actors.map((a) => a.id))];
  const organizations = [...new Set(actors.map((a) => a.organizationId))];
  const accounts = new Map(
    (
      await client.query<{
        id: string;
        organization_id: string;
        account_type: string;
        enabled: boolean;
      }>(
        "SELECT id,organization_id,account_type,enabled FROM users WHERE id=ANY($1::uuid[]) AND organization_id=ANY($2::uuid[]) ORDER BY id FOR SHARE",
        [ids, organizations],
      )
    ).rows.map((r) => [r.id, r]),
  );
  const pageIds = (typeof pageId === "string" ? actors.map(() => pageId) : pageId).map((id) =>
    id.toLowerCase(),
  );
  const pages = new Map(
    (
      await client.query<{
        id: string;
        organization_id: string;
        project_id: string | null;
        owner_id: string | null;
        archived_at: Date | null;
      }>(
        "SELECT id,organization_id,project_id,owner_id,archived_at FROM pages WHERE id=ANY($1::uuid[]) AND organization_id=ANY($2::uuid[]) ORDER BY id FOR SHARE",
        [[...new Set(pageIds)], organizations],
      )
    ).rows.map((row) => [row.id, row]),
  );
  const projectReaders = new Map<string, Set<string>>();
  actors.forEach((actor, index) => {
    const page = pages.get(pageIds[index]!);
    if (!page?.project_id || page.archived_at || page.organization_id !== actor.organizationId) return;
    const readers = projectReaders.get(page.project_id) ?? new Set<string>();
    readers.add(actor.id);
    projectReaders.set(page.project_id, readers);
  });
  const memberships = new Map<string, Map<string, ProjectAccess>>();
  const projectOrganizations = new Map<string, string>();
  if (projectReaders.size) {
    const projects = await client.query<{ id: string; organization_id: string }>(
      "SELECT id,organization_id FROM projects WHERE id=ANY($1::uuid[]) AND organization_id=ANY($2::uuid[]) ORDER BY id FOR SHARE",
      [[...projectReaders.keys()], organizations],
    );
    for (const project of projects.rows) {
      projectOrganizations.set(project.id, project.organization_id);
      memberships.set(
        project.id,
        await memberAccess(project.id, [...projectReaders.get(project.id)!], client, true),
      );
    }
  }
  const sessions = [...new Set(actors.flatMap((a) => (a.sessionId ? [a.sessionId] : [])))].sort();
  const revoked = new Set<string>();
  if (sessions.length) {
    await client.query(
      "WITH keys AS MATERIALIZED (SELECT unnest($1::text[]) AS key ORDER BY key) SELECT pg_advisory_xact_lock_shared(hashtextextended(key,0)) FROM keys",
      [sessions.map((sid) => `polka:session:${sid}`)],
    );
    // Never combine this lookup with the locking statement: that statement's MVCC snapshot
    // precedes a concurrent logout commit and could incorrectly authorize the old session.
    for (const r of (
      await client.query<{ sid: string }>("SELECT sid FROM revoked_sessions WHERE sid=ANY($1::text[])", [
        sessions,
      ])
    ).rows)
      revoked.add(r.sid);
  }
  const now = Date.now();
  return actors.map((actor, index) => {
    const account = accounts.get(actor.id);
    const page = pages.get(pageIds[index]!);
    if (
      !page ||
      page.archived_at ||
      !account?.enabled ||
      account.organization_id !== actor.organizationId ||
      actor.organizationId !== page.organization_id ||
      actor.expiresAt <= now ||
      (actor.sessionId && revoked.has(actor.sessionId))
    )
      return null;
    if (page.project_id) {
      if (projectOrganizations.get(page.project_id) !== page.organization_id) return null;
      const access = memberships.get(page.project_id)?.get(actor.id);
      return access?.capabilities.includes("read") ? access : null;
    }
    if (page.owner_id !== actor.id || account.account_type !== "internal") return null;
    return {
      role: "manager",
      capabilities: ["read", "create", "edit_fields", "manage_structure", "comment", "attach", "export"],
    };
  });
}
