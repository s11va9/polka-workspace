import { randomUUID } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { lockSession, lockActor, requireActiveProject, journal } from "@polka/identity-port";
import {
  WorkSnapshotSchema,
  WorkTemplateSchema,
  WorkTemplateCardSchema,
  WorkTemplateListSchema,
  WorkTemplateResultSchema,
  CreateProjectSchema,
  type WorkSnapshot,
  type WorkTemplateSave,
  type WorkTemplateUpdate,
  type WorkTemplateApply,
} from "@polka/contracts";
import {
  guardWorkTemplateSource,
  guardTemplateBoard,
  captureWorkSnapshot,
  initializeTemplateProject,
  applyWorkSnapshot,
  lockTemplateProject,
} from "../../tasks/index.js";
import { createProjectWithin } from "../../workspace/index.js";
import { idempotent, assertVersion, emit } from "../../../commands.js";
import * as repo from "../infrastructure/templates.repository.js";
const missing = () => new DomainError("not_found", 404, "Шаблон недоступен");
async function locate(c: PoolClient, actor: Actor, id: string, copy = false) {
  const row = await repo.find(c, actor.organizationId, id);
  if (!row) throw missing();
  await guardWorkTemplateSource(c, actor, row.project_id, row.source_task_id, copy);
  return row;
}
async function revision(c: PoolClient, actor: Actor, row: repo.Row, id: string) {
  const r = (
    await c.query<{ snapshot: unknown }>(
      "SELECT snapshot FROM work_template_revisions WHERE template_id=$1 AND id=$2 AND organization_id=$3",
      [row.id, id, actor.organizationId],
    )
  ).rows[0];
  if (!r) throw missing();
  return WorkSnapshotSchema.parse(r.snapshot);
}
async function audit(c: PoolClient, actor: Actor, row: repo.Row, cid: string, action: string) {
  await c.query(
    "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,after_data) VALUES($1,$2,$3,$4,$5,$6,$7)",
    [
      randomUUID(),
      actor.organizationId,
      row.project_id,
      actor.id,
      action,
      row.id,
      JSON.stringify({ version: row.version, revisionId: row.revision_id }),
    ],
  );
  await journal(c, {
    organizationId: actor.organizationId,
    actor,
    action,
    objectType: "project",
    objectId: row.project_id,
    correlationId: cid,
  });
  await emit(
    c,
    actor,
    {
      eventType: "project.work_templates_changed",
      aggregateId: row.id,
      aggregateVersion: row.version,
      scopeId: row.project_id,
      payload: { projectId: row.project_id },
    },
    cid,
  );
}
async function insertRevision(
  c: PoolClient,
  actor: Actor,
  templateId: string,
  id: string,
  snapshot: WorkSnapshot,
) {
  await c.query(
    "INSERT INTO work_template_revisions(id,template_id,organization_id,schema_version,snapshot,created_by) VALUES($1,$2,$3,1,$4,$5)",
    [id, templateId, actor.organizationId, JSON.stringify(snapshot), actor.id],
  );
}
export async function listWorkTemplates(actor: Actor, projectId: string, cursor?: string) {
  return transaction(async (c) => {
    await lockTemplateProject(c, projectId);
    const access = await requireActiveProject(actor, projectId, "read", c);
    const rows = (
      await c.query<repo.Row>(
        `SELECT ${repo.projection} FROM work_templates t WHERE t.project_id=$1 AND t.organization_id=$2 ORDER BY t.created_at DESC,t.id DESC LIMIT 101`,
        [projectId, actor.organizationId],
      )
    ).rows;
    const visible: repo.Row[] = [];
    for (const r of rows) {
      try {
        await guardWorkTemplateSource(c, actor, r.project_id, r.source_task_id);
        visible.push(r);
      } catch (e) {
        if (!(e instanceof DomainError && [403, 404].includes(e.status))) throw e;
      }
    }
    const index = cursor ? visible.findIndex((x) => x.id === cursor) : -1;
    if (cursor && index < 0) throw missing();
    const page = visible.slice(index + 1, index + 52);
    await lockSession(c, actor);
    return WorkTemplateListSchema.parse({
      templates: page
        .slice(0, 50)
        .map((r) =>
          repo.card(
            r,
            (r.created_by === actor.id && access.capabilities.includes("create")) ||
              access.capabilities.includes("manage_structure"),
            access.capabilities.includes("export"),
          ),
        ),
      nextCursor: page.length > 50 ? page[49]!.id : null,
    });
  });
}
export async function readWorkTemplate(actor: Actor, id: string, revisionId?: string) {
  return transaction(async (c) => {
    let row = await locate(c, actor, id);
    await lockTemplateProject(c, row.project_id);
    row = (await repo.find(c, actor.organizationId, id))!;
    await guardWorkTemplateSource(c, actor, row.project_id, row.source_task_id);
    const access = await requireActiveProject(actor, row.project_id, "read", c);
    const snapshot = await revision(c, actor, row, revisionId ?? row.revision_id);
    await lockSession(c, actor);
    return WorkTemplateSchema.parse({
      ...repo.card(
        row,
        (row.created_by === actor.id && access.capabilities.includes("create")) ||
          access.capabilities.includes("manage_structure"),
        access.capabilities.includes("export"),
      ),
      revisionId: revisionId ?? row.revision_id,
      snapshot,
    });
  });
}
export async function saveWorkTemplate(actor: Actor, projectId: string, input: WorkTemplateSave) {
  return transaction(async (c) => {
    await lockTemplateProject(c, projectId);
    await guardWorkTemplateSource(c, actor, projectId, input.payload.sourceTaskId ?? null, true);
    await requireActiveProject(actor, projectId, "create", c);
    const result = await idempotent(
      c,
      actor,
      "work_template.save",
      input.commandId,
      { projectId, input },
      WorkTemplateCardSchema,
      async () => {
        if (
          (
            await c.query<{ n: number }>(
              "SELECT count(*)::int AS n FROM work_templates WHERE project_id=$1",
              [projectId],
            )
          ).rows[0]!.n >= 100
        )
          throw new DomainError("quota_exceeded", 409, "Не больше 100 шаблонов проекта");
        const snapshot = await captureWorkSnapshot(
            c,
            actor,
            projectId,
            input.payload.sourceTaskId ?? null,
            input.expectedSourceVersion,
          ),
          id = randomUUID(),
          rev = randomUUID();
        await c.query(
          "INSERT INTO work_templates(id,organization_id,project_id,source_task_id,kind,name,revision_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
          [
            id,
            actor.organizationId,
            projectId,
            input.payload.sourceTaskId ?? null,
            snapshot.kind,
            input.payload.name,
            rev,
            actor.id,
          ],
        );
        await insertRevision(c, actor, id, rev, snapshot);
        const row = (await repo.find(c, actor.organizationId, id))!;
        await audit(c, actor, row, input.commandId, "work_template.saved");
        return repo.card(row, true, true);
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
export async function updateWorkTemplate(actor: Actor, id: string, input: WorkTemplateUpdate) {
  return transaction(async (c) => {
    const source = await locate(c, actor, id, !!input.payload.refresh);
    await lockTemplateProject(c, source.project_id);
    await guardWorkTemplateSource(
      c,
      actor,
      source.project_id,
      source.source_task_id,
      !!input.payload.refresh,
    );
    const row = (await repo.find(c, actor.organizationId, id, true))!;
    if (row.created_by !== actor.id) await requireActiveProject(actor, row.project_id, "manage_structure", c);
    else await requireActiveProject(actor, row.project_id, "create", c);
    const result = await idempotent(
      c,
      actor,
      "work_template.update",
      input.commandId,
      { id, input },
      WorkTemplateCardSchema,
      async () => {
        assertVersion(row.version, input.expectedVersion);
        const rev = input.payload.refresh ? randomUUID() : row.revision_id;
        if (input.payload.refresh)
          await insertRevision(
            c,
            actor,
            id,
            rev,
            await captureWorkSnapshot(c, actor, row.project_id, row.source_task_id),
          );
        await c.query(
          "UPDATE work_templates SET name=$2,revision_id=$3,archived_at=CASE WHEN $4 THEN coalesce(archived_at,now()) END,version=version+1 WHERE id=$1",
          [id, input.payload.name ?? row.name, rev, input.payload.archived ?? !!row.archived_at],
        );
        const next = (await repo.find(c, actor.organizationId, id))!;
        await audit(c, actor, next, input.commandId, "work_template.updated");
        return repo.card(
          next,
          true,
          (await requireActiveProject(actor, next.project_id, "read", c)).capabilities.includes("export"),
        );
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
export async function applyWorkTemplateWithin(
  c: PoolClient,
  actor: Actor,
  id: string,
  input: WorkTemplateApply,
) {
  const source = await locate(c, actor, id, true),
    dest = input.payload.projectId;
  if (source.kind === "task" && (!dest || !input.payload.boardId))
    throw new DomainError("invalid_template", 400, "Выберите проект и доску для задачи");
  if (source.kind === "project" && (dest || input.payload.boardId || !input.payload.name))
    throw new DomainError("invalid_template", 400, "Для проекта укажите новое имя без целевой доски");
  for (const p of [...new Set([source.project_id, ...(dest ? [dest] : [])])].sort())
    await lockTemplateProject(c, p);
  await guardWorkTemplateSource(c, actor, source.project_id, source.source_task_id, true);
  const row = (await repo.find(c, actor.organizationId, id, true))!;
  if (row.archived_at)
    throw new DomainError("template_archived", 409, "Восстановите шаблон перед применением");
  if (dest) await requireActiveProject(actor, dest, ["create", "edit_fields", "manage_structure"], c);
  else {
    const current = await lockActor(c, actor);
    if (current.accountType !== "internal")
      throw new DomainError("forbidden", 403, "Проект может создать только сотрудник");
  }
  const snapshot = await revision(c, actor, row, input.payload.revisionId);
  const result = await idempotent(
    c,
    actor,
    "work_template.apply",
    input.commandId,
    { id, input },
    WorkTemplateResultSchema,
    async () => {
      let projectId = dest;
      let map: Map<string, string>;
      if (!projectId) {
        const project = await createProjectWithin(
          c,
          actor,
          CreateProjectSchema.parse({ commandId: randomUUID(), payload: { name: input.payload.name } }),
        );
        projectId = project.id;
        map = await initializeTemplateProject(c, actor, projectId, snapshot, input.commandId);
      } else map = new Map(snapshot.boards.map((b) => [b.id, input.payload.boardId!]));
      const result = await applyWorkSnapshot(
        c,
        actor,
        projectId,
        snapshot,
        input.payload.dateOffsetDays,
        map,
      );
      await audit(c, actor, row, input.commandId, "work_template.applied");
      return result;
    },
  );
  await requireActiveProject(actor, result.projectId, "read", c);
  await lockSession(c, actor);
  return result;
}
export async function applyWorkTemplate(actor: Actor, id: string, input: WorkTemplateApply) {
  return transaction((c) => applyWorkTemplateWithin(c, actor, id, input));
}
// Validate a stored delegation with the same source/target guards, without creating any entities.
export async function guardWorkTemplateApplication(
  c: PoolClient,
  actor: Actor,
  id: string,
  input: WorkTemplateApply,
) {
  const source = await locate(c, actor, id, true),
    dest = input.payload.projectId;
  for (const p of [...new Set([source.project_id, ...(dest ? [dest] : [])])].sort())
    await lockTemplateProject(c, p);
  await guardWorkTemplateSource(c, actor, source.project_id, source.source_task_id, true);
  const row = (await repo.find(c, actor.organizationId, id))!;
  if (row.archived_at) throw new DomainError("template_archived", 409, "Шаблон архивирован");
  if (row.kind === "task" && (!dest || !input.payload.boardId))
    throw new DomainError("invalid_template", 400, "Выберите проект и доску");
  if (row.kind === "project" && (dest || input.payload.boardId || !input.payload.name))
    throw new DomainError("invalid_template", 400, "Укажите имя нового проекта");
  if (dest) await requireActiveProject(actor, dest, ["create", "edit_fields", "manage_structure"], c);
  else if ((await lockActor(c, actor)).accountType !== "internal")
    throw new DomainError("forbidden", 403, "Проект может создать только сотрудник");
  const snapshot = await revision(c, actor, row, input.payload.revisionId);
  if (input.payload.boardId && dest) await guardTemplateBoard(c, actor, dest, input.payload.boardId);
  return { row, snapshot };
}
export const guardWorkTemplateReference = locate;
