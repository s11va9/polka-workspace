import { createHash } from "node:crypto";
import * as Y from "yjs";
import { afterAll, expect, test } from "vitest";
import { pool, transaction } from "@polka/db";
import {
  scratchProject,
  dropScratchProject,
  insertDocumentProbe,
  persisted,
  waitFor,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
// Controlled scheduler profile only, with checkpoint-aware API/collab/worker and enabled worker.
// Use a temporary one-minute schedule; restore the configured five-minute cron afterwards.
// Never invoke the compaction application port or send a job ourselves.
test.skipIf(process.env.POLKA_COMPACTION_SCHEDULE !== "1")(
  "actual Pg-boss cron dispatch compacts a 201-update document through the running worker",
  async () => {
    const f = await scratchProject([[FIXTURES.alice, "manager"]]);
    const doc = new Y.Doc(),
      updates: Buffer[] = [];
    let original = "*/5 * * * *";
    const started = new Date();
    try {
      const schedule = (
        await pool.query<{ cron: string }>(
          "SELECT cron FROM pgboss.schedule WHERE name='document-compaction'",
        )
      ).rows[0];
      expect(schedule?.cron).toBe(original);
      original = schedule!.cron;
      doc.on("update", (update: Uint8Array) => updates.push(Buffer.from(update)));
      for (let i = 0; i < 201; i++) insertDocumentProbe(doc, "x");
      expect(updates).toHaveLength(201);
      await transaction(async (c) => {
        await c.query(
          "INSERT INTO document_updates(document_id,data,checksum) SELECT $1,data,checksum FROM unnest($2::bytea[],$3::text[]) AS u(data,checksum)",
          [f.pageId, updates, updates.map((u) => createHash("sha256").update(u).digest("hex"))],
        );
        await c.query("UPDATE pgboss.schedule SET cron='* * * * *' WHERE name='document-compaction'");
      });
      await waitFor(
        async () =>
          (await pool.query("SELECT 1 FROM document_checkpoints WHERE page_id=$1", [f.pageId])).rowCount ===
          1,
        120000,
      );
      await waitFor(
        async () =>
          (
            await pool.query(
              "SELECT 1 FROM pgboss.job WHERE name='document-compaction' AND state='completed' AND created_on >= $1",
              [started],
            )
          ).rowCount! > 0,
      );
      expect(
        (await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [f.pageId]))
          .rows[0].n,
      ).toBe(0);
      expect(
        (
          await pool.query(
            "SELECT actor_type FROM audit_log WHERE object_id=$1 AND action='page.content_compacted'",
            [f.pageId],
          )
        ).rows,
      ).toEqual([{ actor_type: "system" }]);
      const saved = await persisted(f.pageId);
      try {
        expect(saved.getXmlFragment("default").toString()).toBe(doc.getXmlFragment("default").toString());
      } finally {
        saved.destroy();
      }
      console.log(
        JSON.stringify({
          experiment: "F025-real-pgboss-cron",
          seedUpdates: updates.length,
          configuredCron: original,
          controlledCron: "* * * * *",
          elapsedMs: Date.now() - started.getTime(),
          result: "checkpoint/prune/system-audit/worker-job-completed",
        }),
      );
    } finally {
      await pool.query("UPDATE pgboss.schedule SET cron=$1 WHERE name='document-compaction'", [original]);
      doc.destroy();
      await dropScratchProject(f.projectId);
    }
  },
  150000,
);
