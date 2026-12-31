import { ensureAppendCapacity, indexDocumentTextWithin } from "@polka/document-storage";
import { loadDocument, lockDocument } from "@polka/document-storage";
import { BatchConflict, documentBatch } from "./batch.js";
import { guardRecipients, guardMessage, confirmSequence, type Message } from "./guards.js";
import { hasDocumentCommentAnchors, rebaseDocumentComments } from "@polka/document-comments";
import { Server } from "@hocuspocus/server";
import * as Y from "yjs";
import {
  documentJSON,
  documentFiles,
  legacyProbe,
  EDITOR_SCHEMA_VERSION,
  ensureBlockIdentities,
} from "@polka/document-model";
import { requirePageAttachment } from "@polka/file-storage/page-access";
import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { pool, transaction, type PoolClient } from "@polka/db";
import { z, EventSchema } from "@polka/contracts";
import { DomainError, type Actor } from "@polka/kernel";
import {
  authenticate,
  requirePage,
  pageReaders,
  journalMany,
  SESSION_REVOKED_CHANNEL,
  USER_DISABLED_CHANNEL,
  PAGE_SCOPE_CHANGED_CHANNEL,
  journal,
  lockSession,
} from "@polka/identity-port";
const barrier = z.strictObject({ type: z.literal("barrier"), id: z.uuid() });
const server = new Server<{ actor: Actor }>({
  port: 1234,
  address: "0.0.0.0",
  quiet: true,
  stopOnSignals: false,
  websocketOptions: { maxPayload: 262144 },
  maxUnauthenticatedQueueSize: 65536,
  maxUnauthenticatedQueueMessages: 20,
  maxPendingDocuments: 2,
  async onAuthenticate(data) {
    z.uuid().parse(data.documentName);
    const actor = await authenticate(data.token);
    // Readers without edit rights get the document read-only; Hocuspocus then drops their updates.
    const access = await requirePage(actor, data.documentName, "read");
    data.connectionConfig.readOnly =
      !access.capabilities.includes("edit_fields") ||
      data.requestParameters.get("editorSchema") !== EDITOR_SCHEMA_VERSION;
    if (!data.connectionConfig.readOnly) {
      const upgraded = await transaction(async (c) => {
        await lockDocument(c, data.documentName);
        await requirePage(actor, data.documentName, "edit_fields", c);
        const loaded = await loadDocument(c, data.documentName);
        const { document } = loaded;
        try {
          const update = ensureBlockIdentities(document);
          if (!update) return false;
          const seq = await insertUpdate(c, actor, data.documentName, update, loaded);
          await publishChanges(
            c,
            data.documentName,
            document,
            [{ actor, seq }],
            "page.content_schema_upgraded",
          );
          await lockSession(c, actor);
          await c.query("SELECT pg_notify($1,$2)", ["polka_document_restore", data.documentName]);
          return true;
        } finally {
          document.destroy();
        }
      });
      if (upgraded) await refreshRestoredDocument(data.documentName);
    }
    return { actor };
  },
  async beforeHandleMessage(data) {
    if (Date.now() > data.context.actor.expiresAt) throw new Error("Session expired");
    await guardMessage({ actor: data.context.actor, id: data.documentName, document: data.document });
  },
  async beforeSync(data) {
    if (data.type !== 1 && data.type !== 2) return;
    // Hocuspocus calls this hook before it drops a read-only connection's update: never persist one.
    if (data.connection.readOnly) return;
    if (data.payload.length > 262144) throw new Error("Update too large");
    // Rights can shrink while a connection is open: every update is checked again.

    const validation = new Y.Doc();
    try {
      Y.applyUpdate(validation, data.payload);
    } finally {
      validation.destroy();
    }
    await persistMessage({
      actor: data.context.actor,
      id: data.documentName,
      document: data.document,
      payload: data.payload,
    });
  },
  async onLoadDocument(data) {
    await transaction(async (c) => {
      await requirePage(data.context.actor, data.documentName, "read", c);
      const { document } = await loadDocument(c, data.documentName);
      try {
        Y.applyUpdate(data.document, Y.encodeStateAsUpdate(document));
        documentJSON(data.document, legacyProbe(data.document));
      } finally {
        document.destroy();
      }
    });
    return data.document;
  },
  async onStateless(data) {
    const input = barrier.parse(JSON.parse(data.payload));
    const r = await confirmSequence({
      actor: (data.connection.context as { actor: Actor }).actor,
      id: data.documentName,
      document: data.document,
    });
    data.connection.sendStateless(JSON.stringify({ type: "durable", id: input.id, seq: r }));
  },
});
type Change = { actor: Actor; seq: string };
const persistMessage = documentBatch<Message & { payload: Uint8Array }, void>(
  async (updates) => {
    const { document, id } = updates[0]!;
    const actors = updates.map((item) => item.actor);
    await transaction(async (client) => {
      await lockDocument(client, id);
      await guardRecipients(document, id, client, actors, "edit_fields");
      const loaded = await loadDocument(client, id);
      const candidate = loaded.document;
      try {
        const changes: Change[] = [];
        const storedProbe = legacyProbe(candidate);
        let before = documentFiles(loaded.initialJSON);
        // Single updates keep the original query count, including no-op syncs. Never skip
        // intermediate rebases if a thread exists, even when the final text is identical.
        const trackComments = updates.length === 1 || (await hasDocumentCommentAnchors(client, id));
        for (const { actor, payload } of updates) {
          const previous = trackComments ? new Y.Doc() : null;
          try {
            if (previous) Y.applyUpdate(previous, Y.encodeStateAsUpdate(candidate));
            const beforeState = Y.snapshot(candidate);
            Y.applyUpdate(candidate, payload);
            const after = documentFiles(documentJSON(candidate, storedProbe));
            for (const [fileId, kind] of after) {
              if (before.get(fileId) === kind) continue;
              const file = await requirePageAttachment(client, actor, id, fileId);
              if (kind === "image" && !["image/png", "image/jpeg"].includes(file.content_type))
                throw new Error("document_image_type");
            }
            before = after;
            if (Y.equalSnapshots(beforeState, Y.snapshot(candidate))) continue;
            const seq = await insertUpdate(client, actor, id, payload, loaded);
            changes.push({ actor, seq });
            if (previous) await rebaseDocumentComments(client, id, previous, candidate, seq);
          } finally {
            previous?.destroy();
          }
        }
        if (changes.length) await publishChanges(client, id, candidate, changes);
        if (actors.length === 1) await lockSession(client, actors[0]!);
        else {
          const current = await pageReaders(actors, id, client);
          if (current.some((rights) => !rights?.capabilities.includes("edit_fields")))
            throw new Error("Access revoked");
        }
      } catch (error) {
        if (
          updates.length > 1 &&
          error instanceof Error &&
          (error instanceof DomainError || !("code" in error))
        )
          throw new BatchConflict(error);
        throw error;
      } finally {
        candidate.destroy();
      }
    });
  },
  (item) => item.payload.byteLength,
);

async function insertUpdate(
  client: PoolClient,
  actor: Actor,
  id: string,
  payload: Uint8Array,
  tail: { tailUpdates: number; tailBytes: number },
) {
  if (await ensureAppendCapacity(client, id, tail, payload.byteLength)) {
    tail.tailUpdates = 0;
    tail.tailBytes = 0;
    await journal(client, {
      organizationId: actor.organizationId,
      actor,
      action: "page.content_compacted",
      objectType: "page",
      objectId: id,
    });
  }
  const checksum = createHash("sha256").update(payload).digest("hex");
  const stored = await client.query<{ seq: string }>(
    "INSERT INTO document_updates(document_id,checksum,data,actor_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING seq",
    [id, checksum, Buffer.from(payload), actor.id],
  );
  if (!stored.rows[0]) throw new Error("document_update_conflict");
  tail.tailUpdates++;
  tail.tailBytes += payload.byteLength;
  return stored.rows[0].seq;
}

async function publishChanges(
  client: PoolClient,
  id: string,
  document: Y.Doc,
  changes: Change[],
  action = "page.content_changed",
) {
  const scope = await indexDocumentTextWithin(client, id, document, changes.at(-1)!.seq);
  const events = changes.map(({ actor, seq }) => {
    const correlationId = randomUUID();
    return EventSchema.parse({
      eventId: randomUUID(),
      schemaVersion: 1,
      eventType: scope.project_id ? "document.updated" : "document.personal_updated",
      organizationId: actor.organizationId,
      actorId: actor.id,
      scopeId: scope.project_id ?? scope.owner_id!,
      aggregateId: id,
      aggregateVersion: Number(seq),
      occurredAt: new Date().toISOString(),
      correlationId,
      causationId: correlationId,
      payload: { pageId: id },
    });
  });
  await journalMany(
    client,
    changes.map(({ actor }, index) => ({
      organizationId: actor.organizationId,
      actor,
      action,
      objectType: "page",
      objectId: id,
      correlationId: events[index]!.correlationId,
    })),
  );
  await client.query(
    "INSERT INTO outbox_events(id,scope_id,event) SELECT (event->>'eventId')::uuid,(event->>'scopeId')::uuid,event FROM jsonb_array_elements($1::jsonb) AS records(event)",
    [JSON.stringify(events)],
  );
}
const restoreJobs = new Map<string, Promise<void>>();
let stopping = false;
function refreshRestoredDocument(id: string) {
  const job = (restoreJobs.get(id) ?? Promise.resolve())
    .then(async () => {
      const doc = server.hocuspocus.documents.get(id);
      if (!doc || stopping) return;
      const update = await transaction(async (c) => {
        if (!(await guardRecipients(doc, id, c))) return null;
        const { document: current } = await loadDocument(c, id);
        try {
          documentJSON(current, legacyProbe(current));
          return Y.encodeStateAsUpdate(current);
        } finally {
          current.destroy();
        }
      });
      if (update && server.hocuspocus.documents.get(id) === doc && !stopping)
        Y.applyUpdate(doc, update, "durable-restore");
    })
    .catch(() => {
      console.error("document_restore_refresh_failed");
      for (const connection of server.hocuspocus.documents.get(id)?.getConnections() ?? [])
        connection.close({ code: 1011, reason: "Reload durable document" });
    })
    .finally(() => {
      if (restoreJobs.get(id) === job) restoreJobs.delete(id);
    });
  restoreJobs.set(id, job);
  return job;
}
const scopeListener = await pool.connect();
scopeListener.on("notification", (notice) => {
  if (
    (notice.channel === SESSION_REVOKED_CHANNEL || notice.channel === USER_DISABLED_CHANNEL) &&
    notice.payload
  ) {
    for (const document of server.hocuspocus.documents.values())
      for (const connection of document.getConnections()) {
        const actor = (connection.context as { actor: Actor }).actor;
        if (
          notice.channel === SESSION_REVOKED_CHANNEL
            ? actor.sessionId === notice.payload
            : actor.id === notice.payload
        )
          connection.close({ code: 1008, reason: "Access revoked" });
      }
    return;
  }
  if (notice.channel === "polka_document_restore" && notice.payload) {
    const id = z.uuid().safeParse(notice.payload);
    if (id.success) refreshRestoredDocument(id.data);
    else console.error("invalid_document_restore_notice");
    return;
  }
  if (notice.channel !== PAGE_SCOPE_CHANGED_CHANNEL || !notice.payload) return;
  try {
    const ids = z.array(z.uuid()).max(100).parse(JSON.parse(notice.payload));
    for (const id of ids)
      for (const connection of server.hocuspocus.documents.get(id)?.getConnections() ?? [])
        connection.close({ code: 1008, reason: "Document scope changed" });
  } catch {
    console.error("invalid_page_scope_notice");
  }
});
scopeListener.on("error", () => {
  // Fail closed if immediate tree invalidation becomes unavailable. Compose can restart the service.
  console.error("page_scope_listener_failed");
  void shutdown();
});
await scopeListener.query(`LISTEN ${PAGE_SCOPE_CHANGED_CHANNEL}`);
await scopeListener.query("LISTEN polka_document_restore");
await scopeListener.query(`LISTEN ${SESSION_REVOKED_CHANNEL}`);
await scopeListener.query(`LISTEN ${USER_DISABLED_CHANNEL}`);
await server.listen();
async function heartbeat() {
  try {
    await scopeListener.query("SELECT 1");
    if (!stopping) await writeFile("/tmp/polka-ready", "");
  } catch {
    console.error("collab_heartbeat_failed");
  }
}
const heartbeatTimer = setInterval(() => void heartbeat(), 10000);
void heartbeat();
console.log("Polka collaborative prototype ready");
async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearInterval(heartbeatTimer);
  await Promise.allSettled(restoreJobs.values());
  await server.destroy();
  scopeListener.release();
  await pool.end();
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
