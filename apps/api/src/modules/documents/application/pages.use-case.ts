import { indexDocumentTextWithin } from "@polka/document-storage";
import { randomUUID, createHash } from "node:crypto";
import * as Y from "yjs";
import { documentJSON, replaceDocumentContent, upgradeDocumentContent } from "@polka/document-model";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  PageChildrenSchema,
  PageIconSchema,
  PageCoverSchema,
  PageResultSchema,
  PageReferencesSchema,
  type PageChildrenQuery,
  type PageCreate,
  type PageCommand,
  type Capability,
} from "@polka/contracts";
import {
  lockActor,
  lockSession,
  requirePage,
  requireActiveProject,
  requireProject,
  readableProjects,
  journal,
  PAGE_SCOPE_CHANGED_CHANNEL,
  type ProjectAccess,
} from "@polka/identity-port";
import { taskPageBacklinks } from "../../tasks/index.js";
import { assertVersion, emit, idempotent } from "../../../commands.js";
import {
  PAGE_MAX_DEPTH,
  PAGE_MAX_SCOPE,
  PAGE_MAX_SUBTREE,
  pageConflict,
  pageNotFound,
} from "../domain/pages.js";
import * as repo from "../infrastructure/pages.repository.js";
async function scope(
  c: PoolClient,
  actor: Actor,
  projectId: string | null,
  needed: Capability,
): Promise<ProjectAccess> {
  const current = await lockActor(c, actor);
  if (projectId)
    return needed === "read"
      ? requireProject(current, projectId, needed, c)
      : requireActiveProject(current, projectId, needed, c);
  if (current.accountType !== "internal")
    throw new DomainError("forbidden", 403, "Личные документы доступны сотрудникам");
  return {
    role: "manager",
    capabilities: ["read", "create", "edit_fields", "manage_structure", "comment", "attach", "export"],
  };
}
export async function treeLock(c: PoolClient, actor: Actor, shared = false) {
  await c.query(
    shared
      ? "SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))"
      : "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
    ["polka:page-tree:" + actor.organizationId],
  );
}
async function parent(c: PoolClient, actor: Actor, parentId: string | null, projectId: string | null) {
  if (!parentId) return;
  await requirePage(actor, parentId, "create", c);
  const row = await repo.findPage(c, actor, parentId);
  if (!row || row.project_id !== projectId || row.owner_id !== (projectId ? null : actor.id))
    throw pageNotFound();
}
async function capacity(c: PoolClient, actor: Actor, projectId: string | null, extra: number) {
  const n = (
    await c.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pages WHERE organization_id=$1 AND project_id IS NOT DISTINCT FROM $2::uuid AND owner_id IS NOT DISTINCT FROM $3::uuid",
      [actor.organizationId, projectId, projectId ? null : actor.id],
    )
  ).rows[0]!.n;
  if (n + extra > PAGE_MAX_SCOPE) throw pageConflict("В пространстве допускается до 10000 страниц");
}
async function changed(
  c: PoolClient,
  actor: Actor,
  row: repo.PageRow,
  commandId: string,
  previous?: repo.PageRow,
) {
  const scopes = new Map<string, { projectId: string | null; ownerId: string | null }>();
  for (const r of [previous, row])
    if (r) scopes.set((r.project_id ?? r.owner_id)!, { projectId: r.project_id, ownerId: r.owner_id });
  for (const [id, s] of scopes)
    await emit(
      c,
      actor,
      {
        eventType: s.projectId ? "page.changed" : "page.personal_changed",
        aggregateId: id,
        aggregateVersion: row.version,
        scopeId: id,
        payload: s.projectId ? { projectId: id } : { userId: id },
      },
      commandId,
    );
  await journal(c, {
    organizationId: actor.organizationId,
    actor,
    action: "page.changed",
    objectType: "page",
    objectId: row.id,
    correlationId: commandId,
  });
}
export async function pageChildren(actor: Actor, input: PageChildrenQuery) {
  return transaction(async (c) => {
    const projectId = input.projectId ?? null,
      access = await scope(c, actor, projectId, "read"),
      parentId = input.parentId ?? null;
    if (parentId) {
      await requirePage(actor, parentId, "read", c);
      const r = await repo.findPage(c, actor, parentId);
      if (r?.project_id !== projectId || r.owner_id !== (projectId ? null : actor.id)) throw pageNotFound();
    }
    let position: string | null = null;
    if (input.cursor) {
      const anchor = await repo.findPage(c, actor, input.cursor);
      if (
        !anchor ||
        anchor.archived_at ||
        anchor.project_id !== projectId ||
        anchor.owner_id !== (projectId ? null : actor.id) ||
        anchor.parent_id !== parentId
      )
        throw pageNotFound();
      position = anchor.position;
    }
    const rows = (
      await c.query<repo.PageRow>(
        repo.pageProjection +
          ` WHERE p.organization_id=$1 AND p.project_id IS NOT DISTINCT FROM $2::uuid AND p.owner_id IS NOT DISTINCT FROM $3::uuid AND p.parent_id IS NOT DISTINCT FROM $4::uuid AND p.archived_at IS NULL AND ($5::bigint IS NULL OR (p.position,p.id)>($5::bigint,$6::uuid)) ORDER BY p.position,p.id LIMIT 101`,
        [
          actor.organizationId,
          projectId,
          projectId ? null : actor.id,
          parentId,
          position,
          input.cursor ?? null,
        ],
      )
    ).rows;
    await lockSession(c, actor);
    return PageChildrenSchema.parse({
      pages: rows.slice(0, 100).map((r) => repo.pageCard(r, access)),
      nextCursor: rows.length > 100 ? rows[99]!.id : null,
    });
  });
}
export async function getPage(actor: Actor, id: string) {
  return transaction(async (c) => {
    const access = await requirePage(actor, id, "read", c),
      row = await repo.findPage(c, actor, id);
    if (!row) throw pageNotFound();
    return repo.pageCard(row, access);
  });
}
export async function createPage(actor: Actor, input: PageCreate) {
  return transaction((c) => createPageWithin(c, actor, input));
}
export async function createPageWithin(
  c: PoolClient,
  actor: Actor,
  input: PageCreate,
  prepared?: {
    commandType: string;
    fingerprint: unknown;
    authorize: () => Promise<Parameters<typeof replaceDocumentContent>[1] | null>;
    pageId?: string;
    initialize?: (id: string) => Promise<void>;
  },
) {
  await treeLock(c, actor);
  const p = input.payload;
  await scope(c, actor, p.projectId, "create");
  await parent(c, actor, p.parentId, p.projectId);
  const content = prepared ? await prepared.authorize() : null;
  const result = await idempotent(
    c,
    actor,
    prepared?.commandType ?? "page.create",
    input.commandId,
    prepared?.fingerprint ?? input,
    PageResultSchema,
    async () => {
      if (
        prepared?.commandType === "page.template_create" &&
        !prepared.pageId &&
        (
          await c.query("SELECT 1 FROM document_template_clone_intents WHERE actor_id=$1 AND command_id=$2", [
            actor.id,
            input.commandId,
          ])
        ).rowCount
      )
        throw new DomainError("idempotency_conflict", 409, "Идентификатор команды уже использован");
      await capacity(c, actor, p.projectId, 1);
      if ((await repo.parentDepth(c, p.parentId)) >= PAGE_MAX_DEPTH)
        throw pageConflict("Не больше 16 уровней вложенности");
      const id = prepared?.pageId ?? randomUUID(),
        position = await repo.lastPosition(c, actor, p.projectId, p.parentId);
      await c.query(
        "INSERT INTO pages(id,organization_id,project_id,owner_id,parent_id,title,icon,cover,position) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [
          id,
          actor.organizationId,
          p.projectId,
          p.projectId ? null : actor.id,
          p.parentId,
          p.title,
          p.icon,
          p.cover,
          position,
        ],
      );
      if (prepared?.initialize) await prepared.initialize(id);
      if (content) {
        const doc = new Y.Doc();
        try {
          replaceDocumentContent(doc, upgradeDocumentContent(content, true));
          documentJSON(doc);
          const update = Y.encodeStateAsUpdate(doc);
          await c.query(
            "INSERT INTO document_updates(document_id,checksum,data,actor_id) VALUES($1,$2,$3,$4)",
            [id, createHash("sha256").update(update).digest("hex"), Buffer.from(update), actor.id],
          );
          await indexDocumentTextWithin(c, id, doc);
          await journal(c, {
            organizationId: actor.organizationId,
            actor,
            action: "page.content_changed",
            objectType: "page",
            objectId: id,
            correlationId: input.commandId,
          });
        } finally {
          doc.destroy();
        }
      }
      if (!content) await c.query("UPDATE pages SET search_content_seq=0 WHERE id=$1", [id]);
      const row = (await repo.findPage(c, actor, id))!;
      await changed(c, actor, row, input.commandId);
      return { id, version: 1 };
    },
  );
  await requirePage(actor, result.id, "read", c);
  await lockSession(c, actor);
  return result;
}
export async function editPage(actor: Actor, id: string, input: PageCommand) {
  try {
    return await transaction((c) => editPageWithin(c, actor, id, input));
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "constraint" in error &&
      error.constraint === "database_record_source"
    )
      throw pageConflict("Запись перемещается вместе со страницей своей базы");
    throw error;
  }
}
export async function editPageWithin(c: PoolClient, actor: Actor, id: string, input: PageCommand) {
  await treeLock(c, actor);
  const p = input.payload;
  await requirePage(
    actor,
    id,
    p.action === "move" || p.action === "archive" ? "manage_structure" : "edit_fields",
    c,
    p.action === "archive",
  );
  const row = await repo.findPage(c, actor, id);
  if (!row) throw pageNotFound();
  if (row.project_id)
    await requireActiveProject(
      actor,
      row.project_id,
      p.action === "move" || p.action === "archive" ? "manage_structure" : "edit_fields",
      c,
    );
  if (p.action === "move") {
    await scope(c, actor, p.projectId, "create");
    await scope(c, actor, p.projectId, "manage_structure");
    await parent(c, actor, p.parentId, p.projectId);
  }
  if (p.action === "link" && !p.remove) await requirePage(actor, p.targetId, "read", c);
  const result = await idempotent(
    c,
    actor,
    "page.edit",
    input.commandId,
    { id, ...input },
    PageResultSchema,
    async () => {
      assertVersion(row.version, input.expectedVersion);
      if (p.action === "metadata")
        await c.query(
          "UPDATE pages SET title=$2,icon=$3,cover=$4,version=version+1,updated_at=now() WHERE id=$1",
          [id, p.title, p.icon, p.cover],
        );
      else if (p.action === "link") {
        if (p.targetId === id) throw pageConflict("Страницу нельзя связать с собой");
        if (p.remove)
          await c.query("DELETE FROM page_links WHERE source_id=$1 AND target_id=$2", [id, p.targetId]);
        else {
          const count = (
            await c.query<{ n: number }>("SELECT count(*)::int AS n FROM page_links WHERE source_id=$1", [id])
          ).rows[0]!.n;
          if (count >= 100) throw pageConflict("Не больше 100 исходящих ссылок");
          await c.query(
            "INSERT INTO page_links(id,organization_id,source_id,target_id,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(source_id,target_id) DO NOTHING",
            [randomUUID(), actor.organizationId, id, p.targetId, actor.id],
          );
        }
        await c.query("UPDATE pages SET version=version+1,updated_at=now() WHERE id=$1", [id]);
      } else {
        const subtree = await repo.descendants(c, id);
        if (subtree.length > PAGE_MAX_SUBTREE)
          throw pageConflict("За один перенос допускается до 1000 страниц");
        const ids = subtree.map((r) => r.id);
        await c.query("SELECT id FROM pages WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE", [ids]);
        if (p.action === "archive") {
          if (p.archived === !!row.archived_at) throw pageConflict("Состояние архива уже изменено");
          if (!p.archived && row.parent_id) await requirePage(actor, row.parent_id, "read", c);
          if (p.archived)
            await c.query(
              "UPDATE pages SET archived_at=now(),archive_group=$2,version=version+1,updated_at=now() WHERE id=ANY($1::uuid[]) AND archived_at IS NULL",
              [ids, input.commandId],
            );
          else
            await c.query(
              "UPDATE pages SET archived_at=NULL,archive_group=NULL,version=version+1,updated_at=now() WHERE id=ANY($1::uuid[]) AND (archive_group=$2 OR ($2::uuid IS NULL AND id=$3))",
              [ids, row.archive_group, id],
            );
        } else {
          if (p.parentId && ids.includes(p.parentId)) throw pageConflict("Перенос образует цикл");
          if (
            (await repo.parentDepth(c, p.parentId)) + Math.max(...subtree.map((r) => r.depth)) >
            PAGE_MAX_DEPTH
          )
            throw pageConflict("Не больше 16 уровней вложенности");
          const cross = row.project_id !== p.projectId || row.owner_id !== (p.projectId ? null : actor.id);
          if (cross) await capacity(c, actor, p.projectId, ids.length);
          if (p.beforeId === id) throw pageConflict("Страница не может предшествовать самой себе");
          const before = p.beforeId ? await repo.findPage(c, actor, p.beforeId) : null;
          if (
            p.beforeId &&
            (!before ||
              before.archived_at ||
              before.parent_id !== p.parentId ||
              before.project_id !== p.projectId ||
              before.owner_id !== (p.projectId ? null : actor.id))
          )
            throw pageNotFound();
          // Preserve all document IDs/history while changing the entire subtree's source scope.
          await c.query(
            "UPDATE pages SET project_id=$2,owner_id=$3,version=version+1,updated_at=now() WHERE id=ANY($1::uuid[])",
            [ids, p.projectId, p.projectId ? null : actor.id],
          );
          const position = await repo.lastPosition(c, actor, p.projectId, p.parentId);
          await c.query("UPDATE pages SET parent_id=$2,position=$3 WHERE id=$1", [id, p.parentId, position]);
          if (before) {
            const siblings = (
              await c.query<{ id: string }>(
                "SELECT id FROM pages WHERE organization_id=$1 AND project_id IS NOT DISTINCT FROM $2::uuid AND owner_id IS NOT DISTINCT FROM $3::uuid AND parent_id IS NOT DISTINCT FROM $4::uuid AND archived_at IS NULL AND id<>$5 ORDER BY position,id",
                [actor.organizationId, p.projectId, p.projectId ? null : actor.id, p.parentId, id],
              )
            ).rows.map((r) => r.id);
            siblings.splice(siblings.indexOf(before.id), 0, id);
            await c.query(
              "UPDATE pages p SET position=x.position FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,position bigint) WHERE p.id=x.id",
              [JSON.stringify(siblings.map((sid, i) => ({ id: sid, position: (i + 1) * 1024 })))],
            );
          }
          await c.query(
            "UPDATE personal_items SET project_id=$2 WHERE kind='page' AND target_id=ANY($1::uuid[])",
            [ids, p.projectId],
          );
        }
        // Transactional invalidation: collab closes all affected sockets, including stale authorized ones.
        for (let i = 0; i < ids.length; i += 100)
          await c.query("SELECT pg_notify($1,$2)", [
            PAGE_SCOPE_CHANGED_CHANNEL,
            JSON.stringify(ids.slice(i, i + 100)),
          ]);
      }
      const after = (await repo.findPage(c, actor, id))!;
      await changed(c, actor, after, input.commandId, row);
      return { id, version: after.version };
    },
  );
  await lockSession(c, actor);
  return result;
}
export async function pageLinks(actor: Actor, id: string, includeTaskStatus = false) {
  return transaction(async (c) => {
    await requirePage(actor, id, "read", c);
    const visible = [...(await readableProjects(actor, c)).keys()];
    // Source permissions precede ordering/limit: a hidden backlink does not consume a result slot.
    const query = `SELECT p.id,p.title,'page'::text AS type FROM page_links l JOIN pages p ON p.id=CASE WHEN $2 THEN l.source_id ELSE l.target_id END LEFT JOIN projects project ON project.id=p.project_id WHERE CASE WHEN $2 THEN l.target_id ELSE l.source_id END=$1 AND p.organization_id=$3 AND p.archived_at IS NULL AND ((p.owner_id=$4 AND p.project_id IS NULL) OR (p.project_id=ANY($5::uuid[]) AND project.archived_at IS NULL)) ORDER BY p.title,p.id LIMIT 100`;
    const links = (await c.query(query, [id, false, actor.organizationId, actor.id, visible])).rows;
    const backlinks = (await c.query(query, [id, true, actor.organizationId, actor.id, visible])).rows;
    const taskLinks = await taskPageBacklinks(c, actor, id, includeTaskStatus);
    // Cap the combined surface after each source has already applied ACL.
    return PageReferencesSchema.parse({ links, backlinks: [...backlinks, ...taskLinks].slice(0, 100) });
  });
}

// Public, guarded Page context for composed aggregates. Never expose private page repositories.
export async function pageContextWithin(
  c: PoolClient,
  actor: Actor,
  id: string,
  needed: Capability | readonly Capability[],
  allowArchived = false,
) {
  const access = await requirePage(actor, id, needed, c, allowArchived);
  const page = await repo.findPage(c, actor, id);
  if (!page) throw pageNotFound();
  return {
    id: page.id,
    projectId: page.project_id,
    ownerId: page.owner_id,
    parentId: page.parent_id,
    title: page.title,
    icon: PageIconSchema.parse(page.icon),
    cover: PageCoverSchema.parse(page.cover),
    version: page.version,
    archived: !!page.archived_at,
    access,
  };
}
