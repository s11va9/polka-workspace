import { test, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import { pool, transaction } from "@polka/db";
import { lockDocument } from "@polka/document-storage";
import { hasDocumentCommentAnchors } from "../../../packages/document-comments/src/index.js";
import {
  captureDocumentAnchor,
  documentAnchorContext,
  resolveDocumentAnchor,
  documentJSON,
  replaceDocumentContent,
} from "@polka/document-model";
import {
  DocumentCommentListSchema,
  DocumentCommentDetailSchema,
  DocumentCommentResultSchema,
  type DocumentCommentCommand,
} from "@polka/contracts";
import {
  collab,
  durable,
  persisted,
  waitFor,
  token,
  request,
  scratchProject,
  dropScratchProject,
  insertDocumentProbe,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
test("document writers using uppercase UUIDs serialize with canonical comment and compaction locks", async () => {
  const id = randomUUID().replace(/^./, "a");
  const tryCanonical = async () =>
    (
      await pool.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired",
        [id],
      )
    ).rows[0]!.acquired;
  await transaction(async (c) => {
    await lockDocument(c, id.toUpperCase());
    expect(await tryCanonical()).toBe(false);
  });
  expect(await tryCanonical()).toBe(true);
});
const hasAnchors = (pageId: string) =>
  transaction(async (c) => {
    await lockDocument(c, pageId);
    return hasDocumentCommentAnchors(c, pageId);
  });
const endpoint = (id: string) => `/api/v1/pages/${id}/comments`;
const list = async (jwt: string, page: string, cursor?: string) =>
  DocumentCommentListSchema.parse(
    await (await request(endpoint(page) + (cursor ? `?cursor=${cursor}` : ""), jwt)).json(),
  );
const detail = async (jwt: string, page: string, id: string) =>
  DocumentCommentDetailSchema.parse(await (await request(endpoint(page) + "/" + id, jwt)).json());
const command = (jwt: string, page: string, input: DocumentCommentCommand) =>
  request(endpoint(page) + "/commands", jwt, "POST", input);
async function flush(client: ReturnType<typeof collab>) {
  await waitFor(async () => !client.provider.hasUnsyncedChanges);
  await durable(client.provider);
}
async function createInput(
  jwt: string,
  page: string,
  body = "Обсудим решение",
): Promise<DocumentCommentCommand> {
  const doc = await persisted(page);
  try {
    const anchor = captureDocumentAnchor(documentAnchorContext(doc), 8, 15);
    return {
      commandId: randomUUID(),
      payload: {
        action: "create",
        body,
        expectedContentSeq: (await list(jwt, page)).contentSeq,
        start: Buffer.from(anchor.start).toString("base64"),
        end: Buffer.from(anchor.end).toString("base64"),
      },
    };
  } finally {
    doc.destroy();
  }
}
async function resolvedText(page: string, id: string) {
  const row = (await pool.query("SELECT * FROM document_comment_threads WHERE id=$1", [id])).rows[0];
  if (row.anchor_state === "orphaned") return "orphaned";
  const doc = await persisted(page);
  try {
    return resolveDocumentAnchor(documentAnchorContext(doc), {
      schemaVersion: "2",
      start: row.anchor_start,
      end: row.anchor_end,
      blockId: row.block_id,
      fromOffset: row.from_offset,
      toOffset: row.to_offset,
    });
  } finally {
    doc.destroy();
  }
}
test("live durable edits, structural move and restore atomically preserve identity or permanent orphan without changing thread version", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    client = collab(jwt, f.pageId);
  try {
    await waitFor(async () => client.provider.isSynced);
    insertDocumentProbe(client.document, "Другой блок");
    insertDocumentProbe(client.document, "prefix решение suffix");
    await flush(client);
    const paragraph = client.document.getXmlFragment("default").get(0) as Y.XmlElement;
    paragraph.setAttribute("blockId", String(paragraph.getAttribute("blockId")).toUpperCase());
    await flush(client);
    expect(await hasAnchors(f.pageId)).toBe(false);
    const input = await createInput(jwt, f.pageId),
      res = await command(jwt, f.pageId, input);
    expect(res.status).toBe(201);
    expect(await hasAnchors(f.pageId)).toBe(true);
    const made = DocumentCommentResultSchema.parse(await res.json());
    expect(await (await command(jwt, f.pageId, input)).json()).toEqual(made);
    expect(await resolvedText(f.pageId, made.id)).toMatchObject({ state: "anchored", text: "решение" });
    const root = client.document.getXmlFragment("default");
    const text = (root.get(0) as Y.XmlElement).get(0) as Y.XmlText;
    text.insert(0, "Вводная: ");
    await flush(client);
    expect(await resolvedText(f.pageId, made.id)).toMatchObject({ state: "anchored", text: "решение" });
    const json = documentJSON(client.document);
    replaceDocumentContent(client.document, { ...json, content: json.content!.toReversed() });
    await flush(client);
    expect(await resolvedText(f.pageId, made.id)).toMatchObject({ state: "anchored", text: "решение" });
    expect((await detail(jwt, f.pageId, made.id)).thread.version).toBe(1);
    const seq = (await list(jwt, f.pageId)).contentSeq;
    const snapshot = await (
      await request(`/api/v1/pages/${f.pageId}/versions/commands`, jwt, "POST", {
        commandId: randomUUID(),
        expectedContentSeq: seq,
        payload: { action: "snapshot", name: "Перед удалением" },
      })
    ).json();
    const selected = (root.get(1) as Y.XmlElement).get(0) as Y.XmlText;
    selected.delete(selected.toString().indexOf("решение"), 7);
    await flush(client);
    expect(await resolvedText(f.pageId, made.id)).toBe("orphaned");
    expect(await hasAnchors(f.pageId)).toBe(false);
    expect((await detail(jwt, f.pageId, made.id)).thread.anchor).toEqual({ state: "orphaned" });
    expect(
      (
        await request(`/api/v1/pages/${f.pageId}/versions/commands`, jwt, "POST", {
          commandId: randomUUID(),
          expectedContentSeq: (await list(jwt, f.pageId)).contentSeq,
          payload: { action: "restore", snapshotId: snapshot.snapshotId },
        })
      ).status,
    ).toBe(201);
    await waitFor(async () => client.document.getXmlFragment("default").toString().includes("решение"));
    expect(await resolvedText(f.pageId, made.id)).toBe("orphaned");
    const row = (
      await pool.query("SELECT anchor_seq,version FROM document_comment_threads WHERE id=$1", [made.id])
    ).rows[0];
    expect(row.version).toBe(1);
    expect(BigInt(row.anchor_seq)).toBeGreaterThan(BigInt(seq));
    const journal = (
      await pool.query("SELECT reason,action,object_id FROM audit_log WHERE correlation_id=$1", [
        input.commandId,
      ])
    ).rows;
    expect(JSON.stringify(journal)).not.toContain("Обсудим решение");
  } finally {
    client.close();
    await dropScratchProject(f.projectId);
  }
});
test("current source ACL, author-only edits and deletes, manager resolve, exact retries and stale versions", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member", { denied: ["edit_fields"] }],
    ]),
    jwt = await token(),
    bob = await token("bob"),
    client = collab(jwt, f.pageId);
  try {
    await waitFor(async () => client.provider.isSynced);
    insertDocumentProbe(client.document, "prefix решение suffix");
    await flush(client);
    const made = DocumentCommentResultSchema.parse(
      await (await command(bob, f.pageId, await createInput(bob, f.pageId))).json(),
    );
    const reply = {
      commandId: randomUUID(),
      payload: {
        action: "reply" as const,
        threadId: made.id,
        expectedVersion: 1,
        body: "Ответ руководителя",
      },
    };
    const r = await command(jwt, f.pageId, reply);
    expect(r.status).toBe(201);
    const answer = DocumentCommentResultSchema.parse(await r.json());
    expect(answer.version).toBe(2);
    expect(await (await command(jwt, f.pageId, reply)).json()).toEqual(answer);
    expect(
      (
        await command(jwt, f.pageId, {
          ...reply,
          commandId: randomUUID(),
          payload: { ...reply.payload, body: "Иной ответ" },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await command(jwt, f.pageId, {
          commandId: randomUUID(),
          payload: {
            action: "edit",
            threadId: made.id,
            messageId: made.messageId!,
            expectedVersion: 2,
            body: "Подмена",
          },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await command(bob, f.pageId, {
          commandId: randomUUID(),
          payload: {
            action: "delete_message",
            threadId: made.id,
            messageId: answer.messageId!,
            expectedVersion: 2,
          },
        })
      ).status,
    ).toBe(403);
    const resolve = {
      commandId: randomUUID(),
      payload: { action: "resolve" as const, threadId: made.id, expectedVersion: 2, resolved: true },
    };
    expect((await command(jwt, f.pageId, resolve)).status).toBe(201);
    expect(
      (
        await command(bob, f.pageId, {
          commandId: randomUUID(),
          payload: { action: "reply", threadId: made.id, expectedVersion: 3, body: "Скрытый ответ" },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await command(bob, f.pageId, {
          commandId: randomUUID(),
          payload: { action: "resolve", threadId: made.id, expectedVersion: 3, resolved: false },
        })
      ).status,
    ).toBe(201);
    const deletion = {
      commandId: randomUUID(),
      payload: {
        action: "delete_message" as const,
        threadId: made.id,
        messageId: made.messageId!,
        expectedVersion: 4,
      },
    };
    expect((await command(bob, f.pageId, deletion)).status).toBe(201);
    expect((await detail(jwt, f.pageId, made.id)).messages[0]!.body).toBeNull();
    expect(
      (
        await command(jwt, f.pageId, {
          commandId: randomUUID(),
          payload: { action: "delete_thread", threadId: made.id, expectedVersion: 5 },
        })
      ).status,
    ).toBe(403);
    const outsider = await token("eve");
    expect((await request(endpoint(f.pageId), outsider)).status).toBe(404);
    await pool.query(
      "UPDATE project_members SET denied=ARRAY['comment']::text[] WHERE project_id=$1 AND user_id=$2",
      [f.projectId, FIXTURES.bob],
    );
    expect((await command(bob, f.pageId, deletion)).status).toBe(403);
    expect((await list(bob, f.pageId)).canComment).toBe(false);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.bob,
    ]);
    expect((await request(endpoint(f.pageId) + "/" + made.id, bob)).status).toBe(404);
  } finally {
    client.close();
    await dropScratchProject(f.projectId);
  }
});
test("invalid and foreign ranges, stale text, cross-page cursors and command/audit rollback do not disclose or commit comments", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    g = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token(),
    client = collab(jwt, f.pageId),
    other = collab(jwt, g.pageId);
  try {
    await waitFor(async () => client.provider.isSynced && other.provider.isSynced);
    insertDocumentProbe(client.document, "prefix решение suffix");
    insertDocumentProbe(other.document, "prefix решение suffix");
    await flush(client);
    await flush(other);
    const input = await createInput(jwt, f.pageId),
      foreign = await createInput(jwt, g.pageId);
    if (input.payload.action !== "create" || foreign.payload.action !== "create") throw new Error("fixture");
    expect(
      (
        await command(jwt, f.pageId, {
          ...input,
          commandId: randomUUID(),
          payload: { ...input.payload, start: foreign.payload.start, end: foreign.payload.end },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await command(jwt, f.pageId, {
          ...input,
          commandId: randomUUID(),
          payload: { ...input.payload, start: "eA==" },
        })
      ).status,
    ).toBe(409);
    const text = (client.document.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
    text.insert(0, "До ");
    await flush(client);
    expect((await command(jwt, f.pageId, input)).status).toBe(409);
    const current = await createInput(jwt, f.pageId);
    await pool.query(
      `CREATE FUNCTION polka_f024_comment_fail() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.object_id='${f.pageId}'::uuid AND NEW.action='page.comment_create' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END$$; CREATE TRIGGER polka_f024_comment_fail BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION polka_f024_comment_fail()`,
    );
    try {
      expect((await command(jwt, f.pageId, current)).status).toBe(500);
      expect((await list(jwt, f.pageId)).threads).toHaveLength(0);
      expect(
        (
          await pool.query("SELECT count(*)::int AS n FROM idempotency_records WHERE command_id=$1", [
            current.commandId,
          ])
        ).rows[0].n,
      ).toBe(0);
    } finally {
      await pool.query(
        "DROP TRIGGER IF EXISTS polka_f024_comment_fail ON audit_log; DROP FUNCTION IF EXISTS polka_f024_comment_fail()",
      );
    }
    const made = DocumentCommentResultSchema.parse(await (await command(jwt, f.pageId, current)).json());
    expect((await request(endpoint(g.pageId) + `?cursor=${made.id}`, jwt)).status).toBe(404);
    expect((await request(endpoint(g.pageId) + "/" + made.id, jwt)).status).toBe(404);
    const snapshotResponse = await request(`/api/v1/pages/${f.pageId}/versions/commands`, jwt, "POST", {
      commandId: randomUUID(),
      expectedContentSeq: (await list(jwt, f.pageId)).contentSeq,
      payload: { action: "snapshot", name: "Rollback" },
    });
    expect(snapshotResponse.status).toBe(201);
    const snapshot = await snapshotResponse.json();
    text.insert(0, "Успешно: ");
    await flush(client);
    const orphanSeq = (await list(jwt, f.pageId)).contentSeq;
    await pool.query(
      `CREATE FUNCTION polka_f024_anchor_fail() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.page_id='${f.pageId}'::uuid AND NEW.anchor_seq<>OLD.anchor_seq THEN RAISE EXCEPTION 'fixture anchor rollback'; END IF; RETURN NEW; END$$; CREATE TRIGGER polka_f024_anchor_fail BEFORE UPDATE ON document_comment_threads FOR EACH ROW EXECUTE FUNCTION polka_f024_anchor_fail()`,
    );
    try {
      expect(
        (
          await request(`/api/v1/pages/${f.pageId}/versions/commands`, jwt, "POST", {
            commandId: randomUUID(),
            expectedContentSeq: orphanSeq,
            payload: { action: "restore", snapshotId: snapshot.snapshotId },
          })
        ).status,
      ).toBe(500);
      const closed = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("anchor fault did not stop update")), 10000);
        client.provider.on("close", () => {
          clearTimeout(timer);
          resolve();
        });
      });
      text.insert(0, "Новая правка ");
      await closed;
      expect((await list(jwt, f.pageId)).contentSeq).toBe(orphanSeq);
      const saved = await persisted(f.pageId);
      expect(saved.getXmlFragment("default").toString()).not.toContain("Новая правка");
      saved.destroy();
      expect(
        (await pool.query("SELECT count(*)::int AS n FROM document_snapshots WHERE page_id=$1", [f.pageId]))
          .rows[0].n,
      ).toBe(1);
    } finally {
      await pool.query(
        "DROP TRIGGER IF EXISTS polka_f024_anchor_fail ON document_comment_threads; DROP FUNCTION IF EXISTS polka_f024_anchor_fail()",
      );
    }
  } finally {
    client.close();
    other.close();
    await dropScratchProject(f.projectId);
    await dropScratchProject(g.projectId);
  }
});
