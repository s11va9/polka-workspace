import { ensureAppendCapacity, indexDocumentTextWithin, loadDocument } from "@polka/document-storage";
import { rebaseDocumentComments } from "@polka/document-comments";
import { randomUUID, createHash } from "node:crypto";
import * as Y from "yjs";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { requirePage, journal, lockSession } from "@polka/identity-port";
import {
  DocumentVersionCardSchema,
  DocumentVersionListSchema,
  DocumentVersionSchema,
  DocumentVersionResultSchema,
  type DocumentVersionQuery,
  type DocumentVersionCommand,
} from "@polka/contracts";
import {
  documentJSON,
  legacyProbe,
  validateDocumentJSON,
  documentFiles,
  replaceDocumentContent,
  supportedDocumentSchema,
  upgradeDocumentContent,
  type DocumentSchemaVersion,
} from "@polka/document-model";
import { idempotent, emit } from "../../../commands.js";
import * as repo from "../infrastructure/docversions.repository.js";
const missing = () => new DomainError("not_found", 404, "Версия недоступна");
function card(row: repo.SnapshotRow) {
  if (!supportedDocumentSchema(row.schema_version))
    throw new DomainError("schema_conflict", 409, "Эта версия создана другим редактором. Обновите ПОЛКУ.");
  return DocumentVersionCardSchema.parse({
    id: row.id,
    pageId: row.page_id,
    name: row.name,
    contentSeq: row.content_seq,
    schemaVersion: row.schema_version,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    reason: row.reason,
  });
}
export async function listVersions(actor: Actor, id: string, q: DocumentVersionQuery) {
  return transaction(async (c) => {
    await requirePage(actor, id, "read", c);
    const after = q.cursor ? await repo.find(c, q.cursor, id) : undefined;
    if (q.cursor && !after) throw missing();
    const rows = await repo.list(c, id, after),
      items = rows.slice(0, 50);
    return DocumentVersionListSchema.parse({
      contentSeq: await repo.currentSequence(c, id),
      versions: items.map(card),
      nextCursor: rows.length > 50 ? items.at(-1)!.id : null,
    });
  });
}
export async function readVersion(actor: Actor, pageId: string, id: string) {
  return transaction(async (c) => {
    await requirePage(actor, pageId, "read", c);
    const row = await repo.find(c, id, pageId);
    if (!row) throw missing();
    const metadata = card(row),
      json = validateDocumentJSON(
        row.content as Parameters<typeof validateDocumentJSON>[0],
        row.schema_version as DocumentSchemaVersion,
      );
    return DocumentVersionSchema.parse({
      ...metadata,
      content: { type: "doc", content: json.content ?? [] },
    });
  });
}
async function hint(
  c: PoolClient,
  actor: Actor,
  id: string,
  commandId: string,
  type: "body" | "metadata",
  version: number,
) {
  const p = (
    await c.query<{ project_id: string | null; owner_id: string | null }>(
      "SELECT project_id,owner_id FROM pages WHERE id=$1",
      [id],
    )
  ).rows[0]!;
  await emit(
    c,
    actor,
    {
      eventType:
        type === "body"
          ? p.project_id
            ? "document.updated"
            : "document.personal_updated"
          : p.project_id
            ? "page.changed"
            : "page.personal_changed",
      aggregateId: id,
      aggregateVersion: Math.max(1, version),
      scopeId: p.project_id ?? p.owner_id!,
      payload: { pageId: id },
    },
    commandId,
  );
}
function size(doc: Y.Doc) {
  return (
    Y.encodeStateAsUpdate(doc).length + Buffer.byteLength(JSON.stringify(documentJSON(doc, legacyProbe(doc))))
  );
}
export async function versionCommand(actor: Actor, id: string, input: DocumentVersionCommand) {
  return transaction(async (c) => {
    await repo.lockDocument(c, id);
    await requirePage(actor, id, "edit_fields", c);
    const result = await idempotent(
      c,
      actor,
      "documents.version",
      input.commandId,
      { id, input },
      DocumentVersionResultSchema,
      async () => {
        const seq = await repo.currentSequence(c, id);
        if (seq !== input.expectedContentSeq)
          throw new DomainError("conflict", 409, "Текст изменился. Обновите историю перед действием.");
        const loaded = await loadDocument(c, id);
        const doc = loaded.document;
        try {
          const snapshotId = randomUUID();
          let nextSeq = seq;
          if (input.payload.action === "snapshot") {
            await repo.capacity(c, id, size(doc), 1);
            await repo.snapshot(
              c,
              {
                id: snapshotId,
                organizationId: actor.organizationId,
                pageId: id,
                name: input.payload.name,
                seq,
                actorId: actor.id,
                reason: "manual",
              },
              doc,
            );
          } else {
            const row = await repo.find(c, input.payload.snapshotId, id);
            if (!row) throw missing();
            card(row);
            const json = validateDocumentJSON(
              row.content as Parameters<typeof validateDocumentJSON>[0],
              row.schema_version as DocumentSchemaVersion,
            );
            const before = documentFiles(documentJSON(doc, legacyProbe(doc)));
            for (const [fileId, kind] of documentFiles(json)) {
              if (before.get(fileId) === kind) continue;
              await requirePage(actor, id, "attach", c);
              const file = (
                await c.query<{ content_type: string }>(
                  "SELECT content_type FROM uploads WHERE id=$1 AND page_id=$2 AND organization_id=$3 FOR SHARE",
                  [fileId, id, actor.organizationId],
                )
              ).rows[0];
              if (!file || (kind === "image" && !["image/png", "image/jpeg"].includes(file.content_type)))
                throw new DomainError("conflict", 409, "Историческое вложение недоступно для этой страницы");
            }
            const beforeBytes = size(doc),
              beforeId = randomUUID(),
              vector = Y.snapshot(doc);
            // Capacity is checked before either snapshot can survive the transaction.
            const prior = new Y.Doc();
            Y.applyUpdate(prior, Y.encodeStateAsUpdate(doc));
            try {
              const update = replaceDocumentContent(doc, upgradeDocumentContent(json));
              await repo.capacity(c, id, beforeBytes + size(doc), 2);
              await repo.snapshot(
                c,
                {
                  id: beforeId,
                  organizationId: actor.organizationId,
                  pageId: id,
                  name: ("До восстановления: " + row.name).slice(0, 120),
                  seq,
                  actorId: actor.id,
                  reason: "before_restore",
                },
                prior,
              );
              if (!Y.equalSnapshots(vector, Y.snapshot(doc))) {
                if (await ensureAppendCapacity(c, id, loaded, update.byteLength))
                  await journal(c, {
                    organizationId: actor.organizationId,
                    actor,
                    action: "page.content_compacted",
                    objectType: "page",
                    objectId: id,
                    correlationId: input.commandId,
                  });
                nextSeq = (
                  await c.query<{ seq: string }>(
                    "INSERT INTO document_updates(document_id,checksum,data,actor_id) VALUES($1,$2,$3,$4) RETURNING seq::text",
                    [id, createHash("sha256").update(update).digest("hex"), Buffer.from(update), actor.id],
                  )
                ).rows[0]!.seq;
                await indexDocumentTextWithin(c, id, doc);
                await rebaseDocumentComments(c, id, prior, doc, nextSeq);
                await journal(c, {
                  organizationId: actor.organizationId,
                  actor,
                  action: "page.content_changed",
                  objectType: "page",
                  objectId: id,
                  correlationId: input.commandId,
                });
                await hint(c, actor, id, input.commandId, "body", Number(nextSeq));
                await c.query("SELECT pg_notify($1,$2)", ["polka_document_restore", id]);
              }
              await repo.snapshot(
                c,
                {
                  id: snapshotId,
                  organizationId: actor.organizationId,
                  pageId: id,
                  name: ("Восстановлено: " + row.name).slice(0, 120),
                  seq: nextSeq,
                  actorId: actor.id,
                  reason: "restored",
                },
                doc,
              );
            } finally {
              prior.destroy();
            }
          }
          await journal(c, {
            organizationId: actor.organizationId,
            actor,
            action: input.payload.action === "snapshot" ? "page.version_created" : "page.version_restored",
            objectType: "page",
            objectId: id,
            correlationId: input.commandId,
          });
          await hint(c, actor, id, input.commandId, "metadata", Number(nextSeq));
          return { id, contentSeq: nextSeq, snapshotId };
        } finally {
          doc.destroy();
        }
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
