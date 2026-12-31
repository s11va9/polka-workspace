import { test, expect, afterAll } from "vitest";
import { randomUUID, createHash } from "node:crypto";
import * as Y from "yjs";
import { pool } from "@polka/db";
import { PageResultSchema, TemplateListSchema, TemplateSchema, TemplateResultSchema } from "@polka/contracts";
import { replaceDocumentContent } from "@polka/document-model";
import {
  token,
  request,
  scratchProject,
  dropScratchProject,
  collab,
  waitFor,
  durable,
  insertDocumentProbe,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
const createInput = (projectId: string | null, template: unknown) => ({
  commandId: randomUUID(),
  payload: { projectId, parentId: null, title: "Новая страница шаблона", icon: "page", cover: "none" },
  template,
});
async function sequence(id: string) {
  return (
    await pool.query<{ seq: string }>(
      "SELECT coalesce(max(seq),0)::text AS seq FROM document_updates WHERE document_id=$1",
      [id],
    )
  ).rows[0]!.seq;
}
test("templates freeze source text, create independent document identity and keep exact retry/current ACL", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    g = await scratchProject([[FIXTURES.bob, "manager"]]),
    jwt = await token(),
    source = collab(jwt, f.pageId);
  try {
    await waitFor(async () => source.provider.isSynced);
    insertDocumentProbe(source.document, "Решение исходной команды");
    await waitFor(async () => !source.provider.hasUnsyncedChanges);
    await durable(source.provider);
    const save = {
      commandId: randomUUID(),
      expectedContentSeq: await sequence(f.pageId),
      payload: { name: "Решение ревизия 1" },
    };
    const s = await request(`/api/v1/pages/${f.pageId}/templates`, jwt, "POST", save);
    expect(s.status).toBe(201);
    const result = TemplateResultSchema.parse(await s.json());
    expect(await (await request(`/api/v1/pages/${f.pageId}/templates`, jwt, "POST", save)).json()).toEqual(
      result,
    );
    insertDocumentProbe(source.document, "Поздняя правка");
    await waitFor(async () => !source.provider.hasUnsyncedChanges);
    await durable(source.provider);
    const preview = TemplateSchema.parse(
      await (await request("/api/v1/page-templates/" + result.id, jwt)).json(),
    );
    expect(JSON.stringify(preview.content)).toContain("Решение исходной команды");
    expect(JSON.stringify(preview.content)).not.toContain("Поздняя правка");
    expect(
      (
        await request(`/api/v1/pages/${f.pageId}/templates`, jwt, "POST", {
          ...save,
          commandId: randomUUID(),
        })
      ).status,
    ).toBe(409);
    const input = createInput(f.projectId, { kind: "saved", id: result.id });
    const r = await request("/api/v1/pages/from-template", jwt, "POST", input);
    expect(r.status).toBe(201);
    const page = PageResultSchema.parse(await r.json());
    expect(page.id).not.toBe(f.pageId);
    expect(await (await request("/api/v1/pages/from-template", jwt, "POST", input)).json()).toEqual(page);
    expect(
      (
        await request("/api/v1/pages/from-template", jwt, "POST", {
          ...input,
          payload: { ...input.payload, title: "Другой ввод" },
        })
      ).status,
    ).toBe(409);
    const copy = collab(jwt, page.id);
    try {
      await waitFor(async () => copy.provider.isSynced);
      expect(copy.document.getXmlFragment("default").toString()).toContain("Решение исходной команды");
      expect(copy.document.getXmlFragment("default").toString()).not.toContain("Поздняя правка");
    } finally {
      copy.provider.destroy();
      copy.document.destroy();
    }
    expect((await request("/api/v1/page-templates/" + result.id, await token("eve"))).status).toBe(404);
    expect(
      (
        await request(
          "/api/v1/pages/from-template",
          jwt,
          "POST",
          createInput(g.projectId, { kind: "saved", id: result.id }),
        )
      ).status,
    ).toBe(404);
    const list = TemplateListSchema.parse(
      await (await request("/api/v1/page-templates?projectId=" + f.projectId, jwt)).json(),
    );
    expect(list.builtins).toHaveLength(3);
    expect(list.templates).toHaveLength(1);
    expect((await request("/api/v1/page-templates?cursor=" + result.id, jwt)).status).toBe(404);
    expect((await request("/api/v1/page-templates/" + result.id, await token("bob"))).status).toBe(200);
    expect(
      (
        await request(
          "/api/v1/pages/from-template",
          await token("bob"),
          "POST",
          createInput(null, { kind: "saved", id: result.id }),
        )
      ).status,
    ).toBe(403);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.bob,
    ]);
    expect(
      (
        await request(
          "/api/v1/pages/from-template",
          await token("bob"),
          "POST",
          createInput(null, { kind: "saved", id: result.id }),
        )
      ).status,
    ).toBe(404);
    await pool.query("UPDATE pages SET archived_at=now() WHERE id=$1", [f.pageId]);
    expect((await request("/api/v1/page-templates/" + result.id, jwt)).status).toBe(404);
    expect((await request("/api/v1/pages/from-template", jwt, "POST", input)).status).toBe(404);
    expect(
      TemplateListSchema.parse(
        await (await request("/api/v1/page-templates?projectId=" + f.projectId, jwt)).json(),
      ).templates,
    ).toHaveLength(0);
  } finally {
    source.provider.destroy();
    source.document.destroy();
    await dropScratchProject(f.projectId);
    await dropScratchProject(g.projectId);
  }
});
test.each([
  ["en", "Agenda"],
  ["zh-CN", "议程"],
])("creates the built-in meeting notes in %s", async (initialLanguage, expected) => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const jwt = await token();
    const input = createInput(f.projectId, { kind: "builtin", key: "meeting", initialLanguage });
    const r = await request("/api/v1/pages/from-template", jwt, "POST", input);
    expect(r.status).toBe(201);
    const page = PageResultSchema.parse(await r.json());
    const copy = collab(jwt, page.id);
    try {
      await waitFor(async () => copy.provider.isSynced);
      const text = copy.document.getXmlFragment("default").toString();
      expect(text).toContain(expected);
      expect(text).not.toContain("Повестка");
    } finally {
      copy.provider.destroy();
      copy.document.destroy();
    }
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("builtin templates seed durable blocks; unknown schema/assets refuse atomically without silent text-only clone", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    for (const key of ["meeting", "decision", "brief"]) {
      const input = createInput(f.projectId, { kind: "builtin", key });
      const r = await request("/api/v1/pages/from-template", jwt, "POST", input);
      expect(r.status).toBe(201);
      const page = PageResultSchema.parse(await r.json());
      expect(await sequence(page.id)).not.toBe("0");
      expect(
        Number(
          (await pool.query("SELECT count(*) FROM audit_log WHERE object_id=$1", [page.id])).rows[0].count,
        ),
      ).toBe(2);
    }
    expect(
      (
        await request(
          "/api/v1/pages/from-template",
          jwt,
          "POST",
          createInput(f.projectId, { kind: "builtin", key: "unknown" }),
        )
      ).status,
    ).toBe(400);
    const rollback = createInput(f.projectId, { kind: "builtin", key: "decision" });
    const count = Number(
      (await pool.query("SELECT count(*) FROM pages WHERE project_id=$1", [f.projectId])).rows[0].count,
    );
    await pool.query(
      `CREATE FUNCTION polka_f024_template_fail() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.correlation_id='${rollback.commandId}'::uuid THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END$$; CREATE TRIGGER polka_f024_template_fail BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION polka_f024_template_fail()`,
    );
    try {
      expect((await request("/api/v1/pages/from-template", jwt, "POST", rollback)).status).toBe(500);
      expect(
        Number(
          (await pool.query("SELECT count(*) FROM pages WHERE project_id=$1", [f.projectId])).rows[0].count,
        ),
      ).toBe(count);
      expect(
        Number(
          (
            await pool.query("SELECT count(*) FROM idempotency_records WHERE command_id=$1", [
              rollback.commandId,
            ])
          ).rows[0].count,
        ),
      ).toBe(0);
    } finally {
      await pool.query(
        "DROP TRIGGER IF EXISTS polka_f024_template_fail ON audit_log; DROP FUNCTION IF EXISTS polka_f024_template_fail()",
      );
    }
    expect((await request("/api/v1/pages/from-template", jwt, "POST", rollback)).status).toBe(201);
    const empty = { commandId: randomUUID(), expectedContentSeq: "0", payload: { name: "Старая схема" } };
    const r = await request(`/api/v1/pages/${f.pageId}/templates`, jwt, "POST", empty);
    expect(r.status).toBe(201);
    const tpl = TemplateResultSchema.parse(await r.json());
    await pool.query("UPDATE document_templates SET schema_version='999' WHERE id=$1", [tpl.id]);
    const before = Number(
      (await pool.query("SELECT count(*) FROM pages WHERE project_id=$1", [f.projectId])).rows[0].count,
    );
    expect(
      (
        await request(
          "/api/v1/pages/from-template",
          jwt,
          "POST",
          createInput(f.projectId, { kind: "saved", id: tpl.id }),
        )
      ).status,
    ).toBe(409);
    const doc = new Y.Doc();
    try {
      replaceDocumentContent(doc, {
        type: "doc",
        content: [{ type: "fileBlock", attrs: { fileId: randomUUID(), kind: "image" } }],
      });
      const u = Y.encodeStateAsUpdate(doc);
      await pool.query(
        "INSERT INTO document_updates(document_id,checksum,data,actor_id) VALUES($1,$2,$3,$4)",
        [f.pageId, createHash("sha256").update(u).digest("hex"), Buffer.from(u), FIXTURES.alice],
      );
    } finally {
      doc.destroy();
    }
    const blocked = await request(`/api/v1/pages/${f.pageId}/templates`, jwt, "POST", {
      commandId: randomUUID(),
      expectedContentSeq: await sequence(f.pageId),
      payload: { name: "Вложение не терять" },
    });
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).code).toBe("template_asset_unavailable");
    expect(
      Number(
        (await pool.query("SELECT count(*) FROM document_templates WHERE page_id=$1", [f.pageId])).rows[0]
          .count,
      ),
    ).toBe(1);
    expect(
      Number(
        (await pool.query("SELECT count(*) FROM pages WHERE project_id=$1", [f.projectId])).rows[0].count,
      ),
    ).toBe(before);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
