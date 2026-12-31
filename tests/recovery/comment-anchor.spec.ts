import { test, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import { pool, transaction } from "@polka/db";
import { compactDocument } from "@polka/document-storage";
import { captureDocumentAnchor, documentAnchorContext, resolveDocumentAnchor } from "@polka/document-model";
import { DocumentCommentListSchema } from "@polka/contracts";
import {
  token,
  request,
  scratchProject,
  dropScratchProject,
  collab,
  persisted,
  waitFor,
  durable,
  insertDocumentProbe,
  FIXTURES,
} from "../helpers.js";
const phase = process.env.POLKA_RECOVERY_PHASE ?? "all",
  run = process.env.POLKA_RECOVERY_RUN ?? randomUUID(),
  title = "comment-anchor-recovery " + run;
afterAll(() => pool.end());
test.runIf(phase !== "verify")(
  "stores a source-scoped comment anchor for a subsequent actual collab restart",
  async () => {
    const f = await scratchProject(
        [
          [FIXTURES.alice, "manager"],
          [FIXTURES.bob, "member"],
        ],
        title,
      ),
      jwt = await token(),
      client = collab(jwt, f.pageId);
    try {
      await waitFor(async () => client.provider.isSynced);
      insertDocumentProbe(client.document, "prefix решение suffix");
      await waitFor(async () => !client.provider.hasUnsyncedChanges);
      await durable(client.provider);
      const doc = await persisted(f.pageId);
      try {
        const anchor = captureDocumentAnchor(documentAnchorContext(doc), 8, 15),
          list = DocumentCommentListSchema.parse(
            await (await request(`/api/v1/pages/${f.pageId}/comments`, jwt)).json(),
          );
        expect(
          (
            await request(`/api/v1/pages/${f.pageId}/comments/commands`, jwt, "POST", {
              commandId: randomUUID(),
              payload: {
                action: "create",
                body: "Recovery fixture",
                expectedContentSeq: list.contentSeq,
                start: Buffer.from(anchor.start).toString("base64"),
                end: Buffer.from(anchor.end).toString("base64"),
              },
            })
          ).status,
        ).toBe(201);
      } finally {
        doc.destroy();
      }
      const checkpoint = await transaction((c) =>
        compactDocument(c, f.pageId, { minUpdates: 1, minBytes: 0 }),
      );
      expect(checkpoint!.pruned).toBeGreaterThan(0);
      expect(
        (await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [f.pageId]))
          .rows[0].n,
      ).toBe(0);
    } finally {
      client.close();
    }
  },
);
test.runIf(phase !== "prepare")(
  "loads durable anchor and rebases new edits after collab restart for two current readers",
  async () => {
    const f = (
      await pool.query<{ id: string; project_id: string }>("SELECT id,project_id FROM pages WHERE title=$1", [
        title,
      ])
    ).rows[0];
    if (!f) throw new Error("Run prepare first");
    const jwt = await token(),
      client = collab(jwt, f.id),
      other = collab(await token("bob"), f.id);
    try {
      await waitFor(async () => client.provider.isSynced && other.provider.isSynced);
      const list = DocumentCommentListSchema.parse(
        await (await request(`/api/v1/pages/${f.id}/comments`, jwt)).json(),
      );
      expect(list.threads).toHaveLength(1);
      expect(list.threads[0]!.anchor.state).toBe("anchored");
      const text = (client.document.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
      text.insert(0, "После рестарта: ");
      await waitFor(async () => !client.provider.hasUnsyncedChanges);
      await durable(client.provider);
      await waitFor(async () =>
        other.document.getXmlFragment("default").toString().includes("После рестарта"),
      );
      const row = (
          await pool.query("SELECT * FROM document_comment_threads WHERE id=$1", [list.threads[0]!.id])
        ).rows[0],
        doc = await persisted(f.id);
      try {
        expect(
          resolveDocumentAnchor(documentAnchorContext(doc), {
            schemaVersion: "2",
            start: row.anchor_start,
            end: row.anchor_end,
            blockId: row.block_id,
            fromOffset: row.from_offset,
            toOffset: row.to_offset,
          }),
        ).toMatchObject({ state: "anchored", text: "решение" });
        expect(BigInt(row.anchor_seq)).toBeGreaterThan(BigInt(list.contentSeq));
        expect(doc.getXmlFragment("default").toString()).toBe(
          other.document.getXmlFragment("default").toString(),
        );
      } finally {
        doc.destroy();
      }
    } finally {
      client.close();
      other.close();
      await dropScratchProject(f.project_id);
    }
  },
);
