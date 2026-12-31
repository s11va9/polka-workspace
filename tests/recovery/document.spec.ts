import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import {
  token,
  waitFor,
  FIXTURES,
  scratchProject,
  dropScratchProject,
  collab,
  durable,
  persisted,
  insertDocumentProbe,
} from "../helpers.js";
// scripts/test/check.sh runs "prepare", restarts collab, then runs "verify" with the same run ID.
// Without a phase both steps run in one process, so the scenario never depends on other tests.
const phase = process.env.POLKA_RECOVERY_PHASE ?? "all";
const run = process.env.POLKA_RECOVERY_RUN ?? randomUUID();
const title = "recovery-probe " + run,
  marker = "recovery-" + run;
afterAll(() => pool.end());
it.runIf(phase !== "verify")("writes a durably acknowledged marker into its own document", async () => {
  const scratch = await scratchProject([[FIXTURES.alice, "manager"]], title);
  const c = collab(await token(), scratch.pageId);
  try {
    await waitFor(async () => c.provider.isSynced);
    insertDocumentProbe(c.document, marker);
    await waitFor(async () => !c.provider.hasUnsyncedChanges);
    await durable(c.provider);
  } finally {
    c.close();
  }
});
it.runIf(phase !== "prepare")(
  "a restarted collaboration process loads exactly the durable PostgreSQL document",
  async () => {
    const page = (
      await pool.query<{ id: string; project_id: string }>("SELECT id,project_id FROM pages WHERE title=$1", [
        title,
      ])
    ).rows[0];
    if (!page) throw new Error("Recovery probe page is missing; run the prepare phase first");
    const expected = await persisted(page.id);
    const c = collab(await token(), page.id);
    try {
      expect(expected.getXmlFragment("default").toString()).toContain(marker);
      await waitFor(async () => c.provider.isSynced);
      expect(c.document.getXmlFragment("default").toString()).toBe(
        expected.getXmlFragment("default").toString(),
      );
    } finally {
      c.close();
      expected.destroy();
      await dropScratchProject(page.project_id);
    }
  },
);
