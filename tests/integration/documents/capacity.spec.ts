import * as Y from "yjs";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { afterAll, expect, test } from "vitest";
import { pool } from "@polka/db";
import { scratchAccount } from "../../keycloak-admin.js";
import {
  collab,
  durable,
  dropScratchProject,
  insertDocumentProbe,
  persisted,
  request,
  scratchProject,
  waitFor,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
const p95 = (samples: number[]) =>
  Number([...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1]!.toFixed(2));
// An explicit, expensive profile, outside routine smoke. Real identities and sockets are required;
// a skipped normal-suite profile never serves as capacity evidence.
test.skipIf(process.env.POLKA_COLLAB_PROFILE !== "1")(
  "50 distinct OIDC editors / one page and 100 active documents retain every durable change",
  async () => {
    const accounts: Awaited<ReturnType<typeof scratchAccount>>[] = [];
    const clients: ReturnType<typeof collab>[] = [];
    let projectId: string | undefined;
    try {
      for (let i = 0; i < 50; i += 5)
        await Promise.all(
          Array.from({ length: 5 }, async () => {
            const account = await scratchAccount();
            accounts.push(account);
            expect((await request("/api/v1/me", account.token)).status).toBe(200);
          }),
        );
      const f = await scratchProject(accounts.map((a) => [a.id, "member"]));
      projectId = f.projectId;
      const editors = accounts.map((a) => collab(a.token, f.pageId));
      clients.push(...editors);
      await waitFor(
        async () => editors.every((c) => c.provider.isAuthenticated && c.provider.isSynced),
        60000,
      );
      await Promise.all(editors.map((c) => durable(c.provider)));
      await pool.query("SELECT pg_notify('polka_collab_profile','fifty')");
      const marker = "capacity-" + randomUUID();
      const ackMs: number[] = [];
      await Promise.all(
        editors.map(async (c, i) => {
          const start = performance.now();
          insertDocumentProbe(c.document, marker + "-" + i + ";");
          await waitFor(async () => !c.provider.hasUnsyncedChanges, 60000);
          await durable(c.provider);
          ackMs.push(performance.now() - start);
        }),
      );
      await waitFor(
        async () => new Set(editors.map((c) => c.document.getXmlFragment("default").toString())).size === 1,
        60000,
      );
      const shared = await persisted(f.pageId);
      const sharedEncodedBytes = Y.encodeStateAsUpdate(shared).byteLength;
      try {
        expect(shared.getXmlFragment("default").toString()).toBe(
          editors[0]!.document.getXmlFragment("default").toString(),
        );
        for (let i = 0; i < 50; i++)
          expect(shared.getXmlFragment("default").toString()).toContain(marker + "-" + i + ";");
      } finally {
        shared.destroy();
      }
      console.log(
        JSON.stringify({
          experiment: "F025-websocket-profile",
          phase: "fifty",
          distinctOidcUsers: accounts.length,
          sockets: editors.length,
          concurrentWrites: 50,
          confirmed: ackMs.length,
          encodedDocumentBytes: sharedEncodedBytes,
          durableAckP95Ms: p95(ackMs),
        }),
      );
      await pool.query("SELECT pg_notify('polka_collab_profile','hundred-warmup')");
      const ids = Array.from({ length: 100 }, () => randomUUID());
      await pool.query(
        "INSERT INTO pages(id,organization_id,project_id,title) SELECT id,$2,$3,'Capacity synthetic page' FROM unnest($1::uuid[]) AS id",
        [ids, FIXTURES.organization, f.projectId],
      );
      const documents = ids.map((id, i) => collab(accounts[i % 50]!.token, id));
      clients.push(...documents);
      await waitFor(
        async () => documents.every((c) => c.provider.isAuthenticated && c.provider.isSynced),
        60000,
      );
      await Promise.all(documents.map((c) => durable(c.provider)));
      await pool.query("SELECT pg_notify('polka_collab_profile','hundred')");
      const manyAckMs: number[] = [];
      await Promise.all(
        documents.map(async (c, i) => {
          const start = performance.now();
          insertDocumentProbe(c.document, marker + "-page-" + i + ";");
          await waitFor(async () => !c.provider.hasUnsyncedChanges, 60000);
          await durable(c.provider);
          manyAckMs.push(performance.now() - start);
        }),
      );
      let maxEncodedBytes = 0;
      for (let i = 0; i < ids.length; i++) {
        const doc = await persisted(ids[i]!);
        try {
          maxEncodedBytes = Math.max(maxEncodedBytes, Y.encodeStateAsUpdate(doc).byteLength);
          expect(doc.getXmlFragment("default").toString()).toContain(marker + "-page-" + i + ";");
        } finally {
          doc.destroy();
        }
      }
      await pool.query("SELECT pg_notify('polka_collab_profile','finished')");
      console.log(
        JSON.stringify({
          experiment: "F025-websocket-profile",
          phase: "hundred",
          distinctOidcUsers: accounts.length,
          profileDocuments: ids.length,
          totalActiveDocuments: ids.length + 1,
          maxEncodedDocumentBytes: maxEncodedBytes,
          totalOpenSockets: clients.length,
          concurrentWrites: 100,
          confirmed: manyAckMs.length,
          durableAckP95Ms: p95(manyAckMs),
          limitation: "one process, small synthetic documents, shared host; not F038 mixed capacity",
        }),
      );
    } finally {
      clients.forEach((c) => c.close());
      if (projectId) await dropScratchProject(projectId);
      for (const account of accounts) {
        await pool.query("DELETE FROM audit_log WHERE actor_id=$1 OR object_id=$1 OR target_user_id=$1", [
          account.id,
        ]);
        await pool.query("DELETE FROM users WHERE id=$1", [account.id]);
        await account.remove();
      }
    }
  },
  240000,
);
