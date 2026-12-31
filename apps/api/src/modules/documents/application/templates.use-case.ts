import { randomUUID, createHash } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { lockActor, lockSession, requirePage, requireProject, journal } from "@polka/identity-port";
import {
  TemplateCardSchema,
  TemplateListSchema,
  TemplateSchema,
  TemplateResultSchema,
  TemplateCloneSchema,
  type TemplateQuery,
  type SaveTemplate,
  type PageFromTemplate,
  PageFromTemplateSchema,
} from "@polka/contracts";
import {
  documentJSON,
  legacyProbe,
  documentFiles,
  validateDocumentJSON,
  EDITOR_SCHEMA_VERSION,
  supportedDocumentSchema,
  type DocumentSchemaVersion,
} from "@polka/document-model";
import {
  captureTemplateAssets,
  guardCloneDestination,
  getCloneBatch,
  guardCloneBatch,
  createCloneBatch,
  cloneStatus,
  renewClone,
  readyCloneReferences,
  publishCloneAssets,
} from "@polka/file-storage/template-assets";
import { idempotent, emit } from "../../../commands.js";
import { createPageWithin } from "./pages.use-case.js";
import * as versions from "../infrastructure/docversions.repository.js";
import * as repo from "../infrastructure/templates.repository.js";
import { builtinTemplates, builtinTemplate } from "../domain/templates.js";
const missing = () => new DomainError("not_found", 404, "Шаблон недоступен");
function card(row: repo.TemplateMetadata, canUse: boolean) {
  if (!supportedDocumentSchema(row.schema_version))
    throw new DomainError("schema_conflict", 409, "Этот шаблон создан другой версией редактора");
  return TemplateCardSchema.parse({
    id: row.id,
    pageId: row.page_id,
    name: row.name,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    schemaVersion: row.schema_version,
    contentSeq: row.content_seq,
    canUse,
    assetCount: row.asset_count,
  });
}
function templateContent(content: unknown, version: DocumentSchemaVersion = EDITOR_SCHEMA_VERSION) {
  return validateDocumentJSON(content as Parameters<typeof validateDocumentJSON>[0], version);
}
export async function listTemplates(actor: Actor, q: TemplateQuery) {
  return transaction(async (c) => {
    const projectId = q.projectId ?? null;
    const current = await lockActor(c, actor);
    let canUse = true;
    if (projectId)
      canUse = (await requireProject(current, projectId, "read", c)).capabilities.includes("export");
    else if (current.accountType !== "internal")
      throw new DomainError("forbidden", 403, "Личные шаблоны доступны сотрудникам");
    const params = [actor.organizationId, projectId, projectId ? null : actor.id];
    const where =
      "t.organization_id=$1 AND p.project_id IS NOT DISTINCT FROM $2::uuid AND p.owner_id IS NOT DISTINCT FROM $3::uuid AND p.archived_at IS NULL";
    const after = q.cursor
      ? (
          await c.query<repo.TemplateMetadata>(
            `SELECT ${repo.templateMetadataProjection} FROM document_templates t JOIN pages p ON p.id=t.page_id WHERE ${where} AND t.id=$4`,
            [...params, q.cursor],
          )
        ).rows[0]
      : undefined;
    if (q.cursor && !after) throw missing();
    const rows = (
      await c.query<repo.TemplateMetadata>(
        `SELECT ${repo.templateMetadataProjection} FROM document_templates t JOIN pages p ON p.id=t.page_id WHERE ${where} AND ($4::timestamptz IS NULL OR (t.created_at,t.id)<($4,$5::uuid)) ORDER BY t.created_at DESC,t.id DESC LIMIT 51`,
        [...params, after?.created_at ?? null, after?.id ?? null],
      )
    ).rows;
    await lockSession(c, actor);
    return TemplateListSchema.parse({
      builtins: builtinTemplates,
      templates: rows.slice(0, 50).map((r) => card(r, canUse)),
      nextCursor: rows.length > 50 ? rows[49]!.id : null,
    });
  });
}
export async function getTemplate(actor: Actor, id: string) {
  return transaction(async (c) => {
    const row = await repo.findTemplate(c, id, actor.organizationId);
    if (!row) throw missing();
    const access = await requirePage(actor, row.page_id, "read", c);
    return TemplateSchema.parse({
      ...card(row, access.capabilities.includes("export")),
      content: templateContent(row.content, row.schema_version as DocumentSchemaVersion),
    });
  });
}
export async function saveTemplate(actor: Actor, pageId: string, input: SaveTemplate) {
  return transaction(async (c) => {
    await versions.lockDocument(c, pageId);
    await requirePage(actor, pageId, ["read", "export", "create"], c);
    return idempotent(
      c,
      actor,
      "page.template_save",
      input.commandId,
      { pageId, input },
      TemplateResultSchema,
      async () => {
        const seq = await versions.currentSequence(c, pageId);
        if (seq !== input.expectedContentSeq)
          throw new DomainError(
            "conflict",
            409,
            "Текст изменился. Обновите страницу перед сохранением шаблона.",
          );
        const n = (
          await c.query<{ n: number }>("SELECT count(*)::int AS n FROM document_templates WHERE page_id=$1", [
            pageId,
          ])
        ).rows[0]!.n;
        if (n >= 1000) throw new DomainError("quota_exceeded", 409, "Не больше 1000 шаблонов одной страницы");
        const doc = await versions.load(c, pageId);
        try {
          const content = templateContent(documentJSON(doc, legacyProbe(doc))),
            assets = await captureTemplateAssets(c, actor, pageId, documentFiles(content)),
            id = randomUUID();
          await c.query(
            "INSERT INTO document_templates(id,organization_id,page_id,name,schema_version,content_seq,content,created_by,assets) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
            [
              id,
              actor.organizationId,
              pageId,
              input.payload.name,
              EDITOR_SCHEMA_VERSION,
              seq,
              JSON.stringify(content),
              actor.id,
              JSON.stringify(assets),
            ],
          );
          await journal(c, {
            organizationId: actor.organizationId,
            actor,
            action: "page.template_created",
            objectType: "page",
            objectId: pageId,
            correlationId: input.commandId,
          });
          const p = (
            await c.query<{ project_id: string | null; owner_id: string | null }>(
              "SELECT project_id,owner_id FROM pages WHERE id=$1",
              [pageId],
            )
          ).rows[0]!;
          await emit(
            c,
            actor,
            {
              eventType: p.project_id ? "page.changed" : "page.personal_changed",
              aggregateId: pageId,
              aggregateVersion: Math.max(1, Number(seq)),
              scopeId: p.project_id ?? p.owner_id!,
              payload: { pageId },
            },
            input.commandId,
          );
          return { id };
        } finally {
          doc.destroy();
        }
      },
    );
  });
}
const fingerprint = (input: unknown) => createHash("sha256").update(JSON.stringify(input)).digest("hex");
function remapFiles(content: unknown, ids: Map<string, string>) {
  const json = structuredClone(templateContent(content));
  const visit = (node: typeof json) => {
    if (node.type === "fileBlock") {
      const id = ids.get(String(node.attrs?.fileId));
      if (!id)
        throw new DomainError("template_asset_unavailable", 409, "Не все вложения шаблона скопированы");
      node.attrs = { ...node.attrs, fileId: id };
    }
    for (const child of node.content ?? []) visit(child);
  };
  visit(json);
  return templateContent(json);
}
export async function createFromTemplate(actor: Actor, input: PageFromTemplate) {
  const template = input.template;
  if (template.kind === "builtin")
    return transaction((c) =>
      createPageWithin(c, actor, input, {
        commandType: "page.template_create",
        fingerprint: input,
        authorize: async () => builtinTemplate(template.key, template.initialLanguage).content,
      }),
    );
  return transaction(async (c) => {
    // Acquire the tree lock before any source/page locks, matching page creation/move.
    await guardCloneDestination(c, actor, input.payload.projectId, input.payload.parentId, false);
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `${actor.id}:page.template_create:${input.commandId}`,
    ]);
    const previous = (
      await c.query<{ id: string; fingerprint: string }>(
        "SELECT id,fingerprint FROM document_template_clone_intents WHERE actor_id=$1 AND command_id=$2",
        [actor.id, input.commandId],
      )
    ).rows[0];
    if (previous) {
      if (previous.fingerprint !== fingerprint(input))
        throw new DomainError(
          "idempotency_conflict",
          409,
          "Идентификатор команды уже использован с другими данными",
        );
      const batch = await getCloneBatch(c, actor, previous.id);
      await guardCloneBatch(c, actor, batch);
      return cloneStatus(c, batch);
    }
    const row = await repo.findTemplate(
      c,
      input.template.kind === "saved" ? input.template.id : "",
      actor.organizationId,
    );
    if (!row) throw missing();
    await requirePage(actor, row.page_id, ["read", "export"], c);
    card(row, true);
    const content = templateContent(row.content, row.schema_version as DocumentSchemaVersion);
    if (!documentFiles(content).size)
      return createPageWithin(c, actor, input, {
        commandType: "page.template_create",
        fingerprint: input,
        authorize: async () => content,
      });
    // Do not allow this command ID to change from an already-completed text template to an asset job.
    if (
      (
        await c.query(
          "SELECT 1 FROM idempotency_records WHERE actor_id=$1 AND command_type='page.template_create' AND command_id=$2",
          [actor.id, input.commandId],
        )
      ).rowCount
    )
      throw new DomainError("idempotency_conflict", 409, "Идентификатор команды уже использован");
    const id = randomUUID();
    await createCloneBatch(c, actor, {
      id,
      pageId: randomUUID(),
      sourcePageId: row.page_id,
      projectId: input.payload.projectId,
      parentId: input.payload.parentId,
      assets: row.assets,
      commandId: input.commandId,
    });
    await c.query(
      "INSERT INTO document_template_clone_intents(id,actor_id,command_id,template_id,fingerprint,input) VALUES($1,$2,$3,$4,$5,$6)",
      [id, actor.id, input.commandId, row.id, fingerprint(input), JSON.stringify(input)],
    );
    return cloneStatus(c, await getCloneBatch(c, actor, id));
  });
}
async function ownedClone(c: PoolClient, actor: Actor, id: string) {
  const row = await getCloneBatch(c, actor, id);
  await guardCloneBatch(c, actor, row);
  return getCloneBatch(c, actor, id, true);
}
export async function templateClone(actor: Actor, id: string) {
  return transaction(async (c) => cloneStatus(c, await ownedClone(c, actor, id)));
}
export async function continueTemplateClone(actor: Actor, id: string) {
  return transaction(async (c) => {
    let row = await ownedClone(c, actor, id);
    row = await renewClone(c, actor, row);
    if (row.state !== "ready") return cloneStatus(c, row);
    const intent = (
      await c.query<{ input: unknown; template_id: string }>(
        "SELECT input,template_id FROM document_template_clone_intents WHERE id=$1 AND actor_id=$2",
        [id, actor.id],
      )
    ).rows[0];
    if (!intent) throw missing();
    const input = PageFromTemplateSchema.parse(intent.input),
      template = await repo.findTemplate(c, intent.template_id, actor.organizationId);
    if (!template) throw missing();
    card(template, true);
    const ids = await readyCloneReferences(c, row),
      content = remapFiles(template.content, ids);
    await createPageWithin(c, actor, input, {
      commandType: "page.template_create",
      fingerprint: input,
      pageId: row.page_id,
      authorize: async () => {
        await guardCloneBatch(c, actor, row);
        return content;
      },
      initialize: async () => {
        await publishCloneAssets(c, actor, row, input.commandId);
      },
    });
    await lockSession(c, actor);
    return cloneStatus(c, await getCloneBatch(c, actor, id));
  });
}
export async function cancelTemplateClone(actor: Actor, id: string, commandId: string) {
  return transaction(async (c) => {
    // An owner can cancel/clean their intent even after loss of source access.
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      "polka:page-tree:" + actor.organizationId,
    ]);
    await lockActor(c, actor);
    await lockSession(c, actor);
    const row = await getCloneBatch(c, actor, id, true);
    const result = await idempotent(
      c,
      actor,
      "page.template_clone_cancel",
      commandId,
      { id },
      TemplateCloneSchema,
      async () => {
        if (row.state === "published") throw new DomainError("conflict", 409, "Страница уже создана");
        await c.query("UPDATE file_clone_batches SET state='cancelled',updated_at=now() WHERE id=$1", [id]);
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "page.template_clone_cancelled",
          objectType: "page",
          objectId: row.source_page_id,
          correlationId: commandId,
        });
        await emit(
          c,
          actor,
          {
            eventType: "personal.changed",
            aggregateId: id,
            aggregateVersion: 1,
            scopeId: actor.id,
            payload: { userId: actor.id },
          },
          commandId,
        );
        return cloneStatus(c, { ...row, state: "cancelled" });
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
