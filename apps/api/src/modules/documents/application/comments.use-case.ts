import { randomUUID } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { requirePage, journal, lockSession, people, type ProjectAccess } from "@polka/identity-port";
import { captureRelativeDocumentAnchor, documentAnchorContext } from "@polka/document-model";
import {
  DocumentCommentListSchema,
  DocumentCommentDetailSchema,
  DocumentCommentResultSchema,
  type DocumentCommentCommand,
  type DocumentCommentQuery,
} from "@polka/contracts";
import { idempotent, assertVersion, emit } from "../../../commands.js";
import * as docs from "../infrastructure/docversions.repository.js";
import * as repo from "../infrastructure/comments.repository.js";
const missing = () => new DomainError("not_found", 404, "Комментарий недоступен");
const forbidden = () => new DomainError("forbidden", 403, "Недостаточно прав для изменения комментария");
const messageDTO = (m: repo.MessageRow, names: Map<string, string>) => ({
  id: m.id,
  threadId: m.thread_id,
  authorId: m.author_id,
  authorName: names.get(m.author_id) ?? "Сотрудник",
  body: m.body,
  createdAt: m.created_at.toISOString(),
  updatedAt: m.updated_at.toISOString(),
  deletedAt: m.deleted_at?.toISOString() ?? null,
});
function canResolve(actor: Actor, row: repo.ThreadRow, access: ProjectAccess) {
  return row.created_by === actor.id || access.capabilities.includes("manage_structure");
}
async function card(
  c: PoolClient,
  actor: Actor,
  row: repo.ThreadRow,
  access: ProjectAccess,
  firstMessage?: repo.MessageRow,
  names?: Map<string, string>,
) {
  const first = firstMessage ?? (await repo.first(c, row.id)),
    authors = names ?? (await people(actor.organizationId, [first.author_id], c));
  return {
    id: row.id,
    pageId: row.page_id,
    createdBy: row.created_by,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    resolvedAt: row.resolved_at?.toISOString() ?? null,
    resolvedBy: row.resolved_by,
    anchorSeq: row.anchor_seq,
    anchor:
      row.anchor_state === "anchored"
        ? {
            state: "anchored",
            schemaVersion: "2",
            start: row.anchor_start.toString("base64"),
            end: row.anchor_end.toString("base64"),
          }
        : { state: "orphaned" },
    firstMessage: messageDTO(first, authors),
    canResolve: access.capabilities.includes("comment") && canResolve(actor, row, access),
    canDelete: access.capabilities.includes("comment") && row.created_by === actor.id,
  };
}
export async function listComments(actor: Actor, pageId: string, q: DocumentCommentQuery) {
  return transaction(async (c) => {
    await docs.lockDocument(c, pageId);
    const access = await requirePage(actor, pageId, "read", c);
    const after = q.cursor ? await repo.thread(c, pageId, q.cursor) : undefined;
    if (q.cursor && (!after || after.deleted_at)) throw missing();
    const rows = await repo.threads(c, pageId, after),
      items = rows.slice(0, 50);
    const firstMessages = new Map(
      (
        await repo.firsts(
          c,
          items.map((row) => row.id),
        )
      ).map((m) => [m.thread_id, m]),
    );
    const names = await people(
      actor.organizationId,
      [...firstMessages.values()].map((m) => m.author_id),
      c,
    );
    return DocumentCommentListSchema.parse({
      threads: await Promise.all(
        items.map((row) => card(c, actor, row, access, firstMessages.get(row.id), names)),
      ),
      nextCursor: rows.length > 50 ? items.at(-1)!.id : null,
      contentSeq: await docs.currentSequence(c, pageId),
      canComment: access.capabilities.includes("comment"),
    });
  });
}
export async function readComment(actor: Actor, pageId: string, id: string, q: DocumentCommentQuery) {
  return transaction(async (c) => {
    await docs.lockDocument(c, pageId);
    const access = await requirePage(actor, pageId, "read", c),
      row = await repo.thread(c, pageId, id);
    if (!row || row.deleted_at) throw missing();
    const after = q.cursor ? await repo.message(c, id, q.cursor) : undefined;
    if (q.cursor && !after) throw missing();
    const rows = await repo.messages(c, id, after),
      items = rows.slice(0, 50);
    const first = await repo.first(c, row.id),
      names = await people(actor.organizationId, [first.author_id, ...items.map((m) => m.author_id)], c);
    return DocumentCommentDetailSchema.parse({
      thread: await card(c, actor, row, access, first, names),
      messages: items.map((m) => messageDTO(m, names)),
      nextCursor: rows.length > 50 ? items.at(-1)!.id : null,
      canComment: access.capabilities.includes("comment"),
    });
  });
}
export async function commentCommand(actor: Actor, pageId: string, input: DocumentCommentCommand) {
  return transaction(async (c) => {
    await docs.lockDocument(c, pageId);
    const access = await requirePage(actor, pageId, ["read", "comment"], c),
      p = input.payload;
    const row = p.action !== "create" ? await repo.thread(c, pageId, p.threadId) : undefined;
    if (p.action !== "create" && (!row || (row.deleted_at && p.action !== "delete_thread"))) throw missing();
    const msg =
      p.action === "edit" || p.action === "delete_message"
        ? await repo.message(c, p.threadId, p.messageId)
        : undefined;
    if ((p.action === "edit" || p.action === "delete_message") && !msg) throw missing();
    if (msg && msg.author_id !== actor.id) throw forbidden();
    if (p.action === "delete_thread" && row!.created_by !== actor.id) throw forbidden();
    if (p.action === "resolve" && !canResolve(actor, row!, access)) throw forbidden();
    const result = await idempotent(
      c,
      actor,
      "documents.comment",
      input.commandId,
      { pageId, input },
      DocumentCommentResultSchema,
      async () => {
        const id = row?.id ?? randomUUID();
        let version = 1,
          messageId: string | null = null;
        if (p.action === "create") {
          const seq = await docs.currentSequence(c, pageId);
          if (seq !== p.expectedContentSeq)
            throw new DomainError("conflict", 409, "Текст изменился. Повторно выделите фрагмент.");
          const n = (
            await c.query<{ n: number }>(
              "SELECT count(*)::int AS n FROM document_comment_threads WHERE page_id=$1 AND deleted_at IS NULL",
              [pageId],
            )
          ).rows[0]!.n;
          if (n >= 1000)
            throw new DomainError("quota_exceeded", 409, "На странице достигнут лимит 1000 обсуждений");
          const doc = await docs.load(c, pageId);
          try {
            let anchor;
            try {
              anchor = captureRelativeDocumentAnchor(
                documentAnchorContext(doc),
                Buffer.from(p.start, "base64"),
                Buffer.from(p.end, "base64"),
              );
            } catch {
              throw new DomainError(
                "invalid_anchor",
                409,
                "Выделение недоступно. Повторно выделите текст в текущей странице.",
              );
            }
            await c.query(
              "INSERT INTO document_comment_threads(id,organization_id,page_id,created_by,anchor_state,anchor_start,anchor_end,block_id,from_offset,to_offset,anchor_seq) VALUES($1,$2,$3,$4,'anchored',$5,$6,$7,$8,$9,$10)",
              [
                id,
                actor.organizationId,
                pageId,
                actor.id,
                Buffer.from(anchor.start),
                Buffer.from(anchor.end),
                anchor.blockId,
                anchor.fromOffset,
                anchor.toOffset,
                seq,
              ],
            );
          } finally {
            doc.destroy();
          }
          messageId = randomUUID();
          await c.query(
            "INSERT INTO document_comment_messages(id,organization_id,thread_id,author_id,body) VALUES($1,$2,$3,$4,$5)",
            [messageId, actor.organizationId, id, actor.id, p.body],
          );
        } else {
          if (row!.deleted_at) throw missing();
          assertVersion(row!.version, p.expectedVersion);
          version = row!.version + 1;
          if (p.action === "reply") {
            if (row!.resolved_at) throw new DomainError("conflict", 409, "Сначала откройте обсуждение снова");
            const n = (
              await c.query<{ n: number }>(
                "SELECT count(*)::int AS n FROM document_comment_messages WHERE thread_id=$1",
                [id],
              )
            ).rows[0]!.n;
            if (n >= 200)
              throw new DomainError("quota_exceeded", 409, "Достигнут лимит 200 сообщений в обсуждении");
            messageId = randomUUID();
            await c.query(
              "INSERT INTO document_comment_messages(id,organization_id,thread_id,author_id,body) VALUES($1,$2,$3,$4,$5)",
              [messageId, actor.organizationId, id, actor.id, p.body],
            );
          } else if (p.action === "edit" || p.action === "delete_message") {
            if (msg!.deleted_at) throw missing();
            messageId = msg!.id;
            await c.query(
              "UPDATE document_comment_messages SET body=$2,deleted_at=$3,updated_at=clock_timestamp() WHERE id=$1",
              [
                messageId,
                p.action === "edit" ? p.body : null,
                p.action === "delete_message" ? new Date() : null,
              ],
            );
          } else if (p.action === "resolve") {
            await c.query("UPDATE document_comment_threads SET resolved_at=$2,resolved_by=$3 WHERE id=$1", [
              id,
              p.resolved ? new Date() : null,
              p.resolved ? actor.id : null,
            ]);
          } else {
            await c.query(
              "UPDATE document_comment_threads SET deleted_at=clock_timestamp(),anchor_state='orphaned',anchor_start=NULL,anchor_end=NULL,block_id=NULL,from_offset=NULL,to_offset=NULL WHERE id=$1",
              [id],
            );
            await c.query(
              "UPDATE document_comment_messages SET body=NULL,deleted_at=coalesce(deleted_at,clock_timestamp()),updated_at=clock_timestamp() WHERE thread_id=$1",
              [id],
            );
          }
          await c.query(
            "UPDATE document_comment_threads SET version=$2,updated_at=clock_timestamp() WHERE id=$1",
            [id, version],
          );
        }
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: `page.comment_${p.action}`,
          objectType: "page",
          objectId: pageId,
          correlationId: input.commandId,
        });
        const scope = (
          await c.query<{ project_id: string | null; owner_id: string | null }>(
            "SELECT project_id,owner_id FROM pages WHERE id=$1",
            [pageId],
          )
        ).rows[0]!;
        await emit(
          c,
          actor,
          {
            eventType: scope.project_id ? "page.changed" : "page.personal_changed",
            aggregateId: pageId,
            aggregateVersion: version,
            scopeId: scope.project_id ?? scope.owner_id!,
            payload: { pageId },
          },
          input.commandId,
        );
        await lockSession(c, actor);
        return { id, pageId, version, messageId };
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
