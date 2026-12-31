import { test, expect, afterAll } from "vitest";
import { randomUUID, createHash } from "node:crypto";
import * as Y from "yjs";
import { pool } from "@polka/db";
import { documentJSON } from "@polka/document-model";
import {
  PageResultSchema,
  DocumentVersionListSchema,
  DocumentVersionSchema,
  TemplateSchema,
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
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
async function legacy(pageId: string) {
  const doc = new Y.Doc(),
    p = new Y.XmlElement("paragraph"),
    text = new Y.XmlText();
  text.insert(0, "Первоначальное решение");
  p.insert(0, [text]);
  doc.getXmlFragment("default").insert(0, [p]);
  const data = Buffer.from(Y.encodeStateAsUpdate(doc));
  const seq = (
    await pool.query<{ seq: string }>(
      "INSERT INTO document_updates(document_id,checksum,data) VALUES($1,$2,$3) RETURNING seq::text",
      [pageId, createHash("sha256").update(data).digest("hex"), data],
    )
  ).rows[0]!.seq;
  const content = documentJSON(doc);
  for (const node of content.content ?? []) delete node.attrs?.blockId;
  doc.destroy();
  return { data, seq, content };
}
test("two current writers upgrade a live legacy document once; schema 1 readers receive it but cannot mutate", async () => {
  const f = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member", { denied: ["edit_fields"] }],
  ]);
  const seeded = await legacy(f.pageId),
    jwt = await token(),
    old = collab(jwt, f.pageId, "1"),
    reader = collab(await token("bob"), f.pageId);
  let one: ReturnType<typeof collab> | undefined, two: ReturnType<typeof collab> | undefined;
  try {
    await waitFor(async () => old.provider.isSynced && reader.provider.isSynced);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [f.pageId]))
        .rows[0].n,
    ).toBe(1);
    one = collab(jwt, f.pageId);
    two = collab(jwt, f.pageId);
    await waitFor(async () => one!.provider.isSynced && two!.provider.isSynced);
    await Promise.all([durable(one.provider), durable(two.provider)]);
    const saved = await persisted(f.pageId),
      id = documentJSON(saved).content![0]!.attrs!.blockId;
    expect(id).toMatch(/^[a-f0-9-]{36}$/);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [f.pageId]))
        .rows[0].n,
    ).toBe(2);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM audit_log WHERE object_id=$1 AND action='page.content_schema_upgraded'",
          [f.pageId],
        )
      ).rows[0].n,
    ).toBe(1);
    await waitFor(async () =>
      [old, reader, one!, two!].every(
        (c) => (c.document.getXmlFragment("default").get(0) as Y.XmlElement).getAttribute("blockId") === id,
      ),
    );
    saved.destroy();
    (old.document.getXmlFragment("default").get(0) as Y.XmlElement).setAttribute("blockId", randomUUID());
    await durable(old.provider);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [f.pageId]))
        .rows[0].n,
    ).toBe(2);
    const first = (
      await pool.query<{ data: Buffer }>(
        "SELECT data FROM document_updates WHERE document_id=$1 ORDER BY seq LIMIT 1",
        [f.pageId],
      )
    ).rows[0]!.data;
    expect(first.equals(seeded.data)).toBe(true);
  } finally {
    one?.close();
    two?.close();
    old.close();
    reader.close();
    await dropScratchProject(f.projectId);
  }
});
test("schema 1 snapshots/templates stay immutable and readable while restore and clone create schema 2 blocks", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    seeded = await legacy(f.pageId),
    jwt = await token(),
    snapshot = randomUUID(),
    template = randomUUID();
  await pool.query(
    "INSERT INTO document_snapshots(id,organization_id,page_id,name,content_seq,schema_version,created_by,reason,content,data) VALUES($1,$2,$3,'Legacy',$4,'1',$5,'manual',$6,$7)",
    [
      snapshot,
      FIXTURES.organization,
      f.pageId,
      seeded.seq,
      FIXTURES.alice,
      JSON.stringify(seeded.content),
      seeded.data,
    ],
  );
  await pool.query(
    "INSERT INTO document_templates(id,organization_id,page_id,name,schema_version,content_seq,content,created_by) VALUES($1,$2,$3,'Legacy','1',$4,$5,$6)",
    [template, FIXTURES.organization, f.pageId, seeded.seq, JSON.stringify(seeded.content), FIXTURES.alice],
  );
  const writer = collab(jwt, f.pageId);
  try {
    await waitFor(async () => writer.provider.isSynced);
    const p = writer.document.getXmlFragment("default").get(0) as Y.XmlElement;
    (p.get(0) as Y.XmlText).insert(0, "Дополнение: ");
    await waitFor(async () => !writer.provider.hasUnsyncedChanges);
    await durable(writer.provider);
    const versions = DocumentVersionListSchema.parse(
      await (await request(`/api/v1/pages/${f.pageId}/versions`, jwt)).json(),
    );
    expect(versions.versions[0]!.schemaVersion).toBe("1");
    const preview = DocumentVersionSchema.parse(
      await (await request(`/api/v1/pages/${f.pageId}/versions/${snapshot}`, jwt)).json(),
    );
    expect(JSON.stringify(preview.content)).not.toContain("blockId");
    const templ = TemplateSchema.parse(
      await (await request(`/api/v1/page-templates/${template}`, jwt)).json(),
    );
    expect(templ.schemaVersion).toBe("1");
    expect(JSON.stringify(templ.content)).not.toContain("blockId");
    const restore = {
      commandId: randomUUID(),
      expectedContentSeq: versions.contentSeq,
      payload: { action: "restore", snapshotId: snapshot },
    };
    const res = await request(`/api/v1/pages/${f.pageId}/versions/commands`, jwt, "POST", restore);
    expect(res.status).toBe(201);
    const result = await res.json();
    expect(
      await (await request(`/api/v1/pages/${f.pageId}/versions/commands`, jwt, "POST", restore)).json(),
    ).toEqual(result);
    await waitFor(async () => !writer.document.getXmlFragment("default").toString().includes("Дополнение"));
    const input = {
      commandId: randomUUID(),
      payload: { projectId: f.projectId, parentId: null, title: "Legacy clone", icon: "page", cover: "none" },
      template: { kind: "saved", id: template },
    };
    const made = await request("/api/v1/pages/from-template", jwt, "POST", input);
    expect(made.status).toBe(201);
    const copy = PageResultSchema.parse(await made.json()),
      restored = await persisted(f.pageId),
      copied = await persisted(copy.id);
    expect(documentJSON(restored).content![0]!.attrs!.blockId).toBeTruthy();
    expect(documentJSON(copied).content![0]!.attrs!.blockId).not.toBe(
      documentJSON(restored).content![0]!.attrs!.blockId,
    );
    copied.destroy();
    restored.destroy();
    expect(
      (await pool.query("SELECT content FROM document_snapshots WHERE id=$1", [snapshot])).rows[0].content,
    ).toEqual(seeded.content);
    expect(
      (await pool.query("SELECT content FROM document_templates WHERE id=$1", [template])).rows[0].content,
    ).toEqual(seeded.content);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM document_snapshots WHERE page_id=$1 AND schema_version='2'",
          [f.pageId],
        )
      ).rows[0].n,
    ).toBe(2);
  } finally {
    writer.close();
    await dropScratchProject(f.projectId);
  }
});
