import { test, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import {
  DocumentVersionListSchema,
  DocumentVersionResultSchema,
  DocumentVersionSchema,
} from "@polka/contracts";
import {
  token,
  request,
  scratchProject,
  dropScratchProject,
  collab,
  waitFor,
  durable,
  insertDocumentProbe,
  persisted,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
const endpoint = (id: string) => `/api/v1/pages/${id}/versions`;
const history = async (jwt: string, id: string) =>
  DocumentVersionListSchema.parse(await (await request(endpoint(id), jwt)).json());
const write = async (c: ReturnType<typeof collab>, text: string) => {
  insertDocumentProbe(c.document, text);
  await waitFor(async () => !c.provider.hasUnsyncedChanges);
  await durable(c.provider);
};
test("immutable snapshot, exact retry, content conflict and live restore retain prior history for two editors", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    alice = collab(jwt, f.pageId),
    bob = collab(await token("bob"), f.pageId);
  try {
    await waitFor(async () => alice.provider.isSynced && bob.provider.isSynced);
    await write(alice, "Первоначальное решение");
    const before = await history(jwt, f.pageId),
      cmd = {
        commandId: randomUUID(),
        expectedContentSeq: before.contentSeq,
        payload: { action: "snapshot", name: "Согласовано" },
      };
    let res = await request(endpoint(f.pageId) + "/commands", jwt, "POST", cmd);
    expect(res.status).toBe(201);
    const snap = DocumentVersionResultSchema.parse(await res.json());
    expect(
      DocumentVersionResultSchema.parse(
        await (await request(endpoint(f.pageId) + "/commands", jwt, "POST", cmd)).json(),
      ),
    ).toEqual(snap);
    await write(alice, "Новая правка");
    await waitFor(async () => bob.document.getXmlFragment("default").toString().includes("Новая правка"));
    const stale = {
      commandId: randomUUID(),
      expectedContentSeq: before.contentSeq,
      payload: { action: "restore", snapshotId: snap.snapshotId },
    };
    expect((await request(endpoint(f.pageId) + "/commands", jwt, "POST", stale)).status).toBe(409);
    expect((await history(jwt, f.pageId)).versions).toHaveLength(1);
    const now = await history(jwt, f.pageId),
      restore = { ...stale, commandId: randomUUID(), expectedContentSeq: now.contentSeq };
    const updateCount = Number(
      (await pool.query("SELECT count(*) FROM document_updates WHERE document_id=$1", [f.pageId])).rows[0]
        .count,
    );
    await pool.query(
      `CREATE FUNCTION polka_f024_restore_fail() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.object_id='${f.pageId}'::uuid AND NEW.action='page.version_restored' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END$$; CREATE TRIGGER polka_f024_restore_fail BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION polka_f024_restore_fail()`,
    );
    try {
      expect((await request(endpoint(f.pageId) + "/commands", jwt, "POST", restore)).status).toBe(500);
      expect((await history(jwt, f.pageId)).versions).toHaveLength(1);
      expect(
        Number(
          (await pool.query("SELECT count(*) FROM document_updates WHERE document_id=$1", [f.pageId])).rows[0]
            .count,
        ),
      ).toBe(updateCount);
      expect(bob.document.getXmlFragment("default").toString()).toContain("Новая правка");
    } finally {
      await pool.query(
        "DROP TRIGGER IF EXISTS polka_f024_restore_fail ON audit_log; DROP FUNCTION IF EXISTS polka_f024_restore_fail()",
      );
    }
    res = await request(endpoint(f.pageId) + "/commands", jwt, "POST", restore);
    expect(res.status).toBe(201);
    const result = DocumentVersionResultSchema.parse(await res.json());
    expect(BigInt(result.contentSeq)).toBeGreaterThan(BigInt(now.contentSeq));
    await waitFor(async () =>
      [alice, bob].every(
        (c) =>
          c.document.getXmlFragment("default").toString().includes("Первоначальное решение") &&
          !c.document.getXmlFragment("default").toString().includes("Новая правка"),
      ),
    );
    expect(
      DocumentVersionResultSchema.parse(
        await (await request(endpoint(f.pageId) + "/commands", jwt, "POST", restore)).json(),
      ),
    ).toEqual(result);
    const list = await history(jwt, f.pageId);
    expect(list.versions).toHaveLength(3);
    const original = DocumentVersionSchema.parse(
      await (await request(endpoint(f.pageId) + "/" + snap.snapshotId, jwt)).json(),
    );
    expect(original.contentSeq).toBe(before.contentSeq);
    expect(JSON.stringify(original.content)).not.toContain("Новая правка");
    expect(
      Number(
        (await pool.query("SELECT count(*) FROM document_updates WHERE document_id=$1", [f.pageId])).rows[0]
          .count,
      ),
    ).toBeGreaterThanOrEqual(3);
    const saved = await persisted(f.pageId);
    expect(saved.getXmlFragment("default").toString()).not.toContain("Новая правка");
    saved.destroy();
  } finally {
    alice.close();
    bob.close();
    await dropScratchProject(f.projectId);
  }
});
test("version list/preview/replay obey current page ACL, foreign cursor is hidden and missing schema is not downgraded", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    g = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    const cmd = {
      commandId: randomUUID(),
      expectedContentSeq: "0",
      payload: { action: "snapshot", name: "Приватная история" },
    };
    const res = await request(endpoint(f.pageId) + "/commands", jwt, "POST", cmd);
    expect(res.status).toBe(201);
    const v = DocumentVersionResultSchema.parse(await res.json());
    expect((await request(endpoint(f.pageId), await token("eve"))).status).toBe(404);
    expect((await request(endpoint(g.pageId) + "/" + v.snapshotId, jwt)).status).toBe(404);
    expect((await request(endpoint(g.pageId) + "?cursor=" + v.snapshotId, jwt)).status).toBe(404);
    await pool.query("UPDATE document_snapshots SET schema_version='999' WHERE id=$1", [v.snapshotId]);
    expect((await request(endpoint(f.pageId) + "/" + v.snapshotId, jwt)).status).toBe(409);
    await pool.query("UPDATE document_snapshots SET schema_version='1' WHERE id=$1", [v.snapshotId]);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.alice,
    ]);
    expect((await request(endpoint(f.pageId) + "/commands", jwt, "POST", cmd)).status).toBe(404);
  } finally {
    await dropScratchProject(f.projectId);
    await dropScratchProject(g.projectId);
  }
});
