import { test, expect, afterAll } from "vitest";
import * as Y from "yjs";
import { pool } from "@polka/db";
import {
  collab,
  durable,
  persisted,
  waitFor,
  token,
  scratchProject,
  dropScratchProject,
  insertDocumentProbe,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
const count = async (id: string) =>
  Number(
    (await pool.query("SELECT count(*) FROM document_updates WHERE document_id=$1", [id])).rows[0].count,
  );
test("schema-aware editor persists content while legacy and future clients cannot erase its blocks", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  const writer = collab(jwt, f.pageId),
    old = collab(jwt, f.pageId, null),
    future = collab(jwt, f.pageId, "999");
  try {
    await waitFor(async () => writer.provider.isSynced && old.provider.isSynced && future.provider.isSynced);
    insertDocumentProbe(writer.document, "Правильный документ");
    await waitFor(async () => !writer.provider.hasUnsyncedChanges);
    await durable(writer.provider);
    const before = await count(f.pageId);
    insertDocumentProbe(old.document, "old overwrite");
    insertDocumentProbe(future.document, "future overwrite");
    await Promise.all([durable(old.provider), durable(future.provider)]);
    expect(await count(f.pageId)).toBe(before);
    const saved = await persisted(f.pageId);
    expect(saved.getXmlFragment("default").toString()).toContain("Правильный документ");
    expect(saved.getXmlFragment("default").toString()).not.toContain("overwrite");
    saved.destroy();
  } finally {
    writer.close();
    old.close();
    future.close();
    await dropScratchProject(f.projectId);
  }
});
test.each(["script", "hidden-map", "missing-file"])(
  "invalid %s update is rejected before PostgreSQL and subsequent readers stay clean",
  async (kind) => {
    const f = await scratchProject([[FIXTURES.alice, "manager"]]),
      jwt = await token(),
      writer = collab(jwt, f.pageId);
    try {
      await waitFor(async () => writer.provider.isSynced);
      insertDocumentProbe(writer.document, "Сохранённый текст");
      await waitFor(async () => !writer.provider.hasUnsyncedChanges);
      await durable(writer.provider);
      const before = await count(f.pageId);
      const disconnected = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("invalid update was not rejected")), 10000);
        writer.provider.on("close", () => {
          clearTimeout(timeout);
          resolve();
        });
      });
      if (kind === "script")
        writer.document.getXmlFragment("default").insert(0, [new Y.XmlElement("script")]);
      else if (kind === "hidden-map") writer.document.getMap("hidden").set("payload", "forbidden");
      else {
        const file = new Y.XmlElement("fileBlock");
        file.setAttribute("fileId", "50000000-0000-4000-8000-000000000001");
        file.setAttribute("kind", "file");
        writer.document.getXmlFragment("default").insert(0, [file]);
      }
      await disconnected;
      writer.close();
      expect(await count(f.pageId)).toBe(before);
      const reader = collab(jwt, f.pageId);
      try {
        await waitFor(async () => reader.provider.isSynced);
        expect(reader.document.getXmlFragment("default").toString()).toContain("Сохранённый текст");
        expect(reader.document.getXmlFragment("default").toString()).not.toContain("script");
        expect(reader.document.share.has("hidden")).toBe(false);
      } finally {
        reader.close();
      }
    } finally {
      writer.close();
      await dropScratchProject(f.projectId);
    }
  },
);

test("legacy S00 probe remains unchanged while its real editor fragment stays editable", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    old = new Y.Doc();
  old.getText("probe").insert(0, "S00 legacy marker");
  insertDocumentProbe(old, "Старый текст");
  const data = Y.encodeStateAsUpdate(old),
    { createHash } = await import("node:crypto");
  await pool.query("INSERT INTO document_updates(document_id,checksum,data) VALUES($1,$2,$3)", [
    f.pageId,
    createHash("sha256").update(data).digest("hex"),
    Buffer.from(data),
  ]);
  old.destroy();
  const client = collab(await token(), f.pageId);
  try {
    await waitFor(async () => client.provider.isSynced);
    insertDocumentProbe(client.document, "Новая заметка");
    await waitFor(async () => !client.provider.hasUnsyncedChanges);
    await durable(client.provider);
    let saved = await persisted(f.pageId);
    expect(saved.getText("probe").toString()).toBe("S00 legacy marker");
    expect(saved.getXmlFragment("default").toString()).toContain("Новая заметка");
    saved.destroy();
    const before = await count(f.pageId),
      closed = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("legacy overwrite accepted")), 10000);
        client.provider.on("close", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    client.document.getText("probe").insert(0, "overwrite");
    await closed;
    expect(await count(f.pageId)).toBe(before);
    saved = await persisted(f.pageId);
    expect(saved.getText("probe").toString()).toBe("S00 legacy marker");
    saved.destroy();
  } finally {
    client.close();
    await dropScratchProject(f.projectId);
  }
});

test("content actor, audit and outbox are atomic and sync replay adds no duplicate effect", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token(),
    writer = collab(jwt, f.pageId);
  try {
    await waitFor(async () => writer.provider.isSynced);
    insertDocumentProbe(writer.document, "Автор и журнал");
    await waitFor(async () => !writer.provider.hasUnsyncedChanges);
    await durable(writer.provider);
    const before = await count(f.pageId),
      audits = Number(
        (
          await pool.query(
            "SELECT count(*) FROM audit_log WHERE object_id=$1 AND action='page.content_changed'",
            [f.pageId],
          )
        ).rows[0].count,
      ),
      effects = Number(
        (
          await pool.query(
            "SELECT count(*) FROM outbox_events WHERE event->>'aggregateId'=$1 AND event->>'eventType'='document.updated'",
            [f.pageId],
          )
        ).rows[0].count,
      );
    expect(audits).toBe(before);
    expect(effects).toBe(before);
    expect(
      (await pool.query("SELECT DISTINCT actor_id FROM document_updates WHERE document_id=$1", [f.pageId]))
        .rows,
    ).toEqual([{ actor_id: FIXTURES.alice }]);
    const replay = collab(jwt, f.pageId);
    try {
      await waitFor(async () => replay.provider.isSynced);
      await durable(replay.provider);
      expect(await count(f.pageId)).toBe(before);
    } finally {
      replay.close();
    }
  } finally {
    writer.close();
    await dropScratchProject(f.projectId);
  }
});
test("audit failure rolls back a valid update and its outbox before readers see it", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    writer = collab(await token(), f.pageId);
  let installed = false;
  try {
    await waitFor(async () => writer.provider.isSynced);
    const before = await count(f.pageId);
    await pool.query(
      `CREATE FUNCTION polka_doc_audit_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'document test audit fault'; END $$; CREATE TRIGGER polka_doc_audit_fault BEFORE INSERT ON audit_log FOR EACH ROW WHEN(NEW.object_id='${f.pageId}'::uuid AND NEW.action='page.content_changed') EXECUTE FUNCTION polka_doc_audit_fault();`,
    );
    installed = true;
    const closed = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("audit fault did not stop update")), 10000);
      writer.provider.on("close", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    insertDocumentProbe(writer.document, "Откатываем эту запись");
    await closed;
    expect(await count(f.pageId)).toBe(before);
    expect(
      Number(
        (
          await pool.query(
            "SELECT count(*) FROM outbox_events WHERE event->>'aggregateId'=$1 AND event->>'eventType'='document.updated'",
            [f.pageId],
          )
        ).rows[0].count,
      ),
    ).toBe(0);
  } finally {
    writer.close();
    if (installed)
      await pool.query(
        "DROP TRIGGER polka_doc_audit_fault ON audit_log; DROP FUNCTION polka_doc_audit_fault()",
      );
    await dropScratchProject(f.projectId);
  }
});
