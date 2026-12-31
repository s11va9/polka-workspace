import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { pool, transaction, schemaDrift } from "@polka/db";
import {
  SearchResultSchema,
  TaskCardSchema,
  DocumentVersionListSchema,
  DocumentVersionResultSchema,
} from "@polka/contracts";
import { lockDocument, loadDocument, indexDocumentTextWithin } from "@polka/document-storage";
import { pages, pageSearchChunks } from "../../../apps/api/src/modules/documents/infrastructure/schema.js";
import { tasks } from "../../../apps/api/src/modules/tasks/infrastructure/schema.js";
import {
  token,
  request,
  command,
  scratchProject,
  dropScratchProject,
  collab,
  waitFor,
  durable,
  insertDocumentProbe,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
const read = async (jwt: string, q: string, extra: Record<string, string> = {}) => {
  const res = await request("/api/v1/search?" + new URLSearchParams({ q, ...extra }), jwt);
  expect(res.status).toBe(200);
  return SearchResultSchema.parse(await res.json());
};
const create = async (jwt: string, projectId: string, title: string, body = "") => {
  const res = await request(
    "/api/v1/tasks",
    jwt,
    "POST",
    command({
      projectId,
      title,
      description: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: body || title }] }],
      },
    }),
  );
  expect(res.status).toBe(201);
  return TaskCardSchema.parse(await res.json());
};
test("source FTS, Russian stemming, body, key, typo and bounded paging; ORM matches generated columns", async () => {
  const jwt = await token(),
    f = await scratchProject([[FIXTURES.alice, "manager"]]),
    tag = "needle" + randomUUID().replaceAll("-", "");
  try {
    const a = await create(jwt, f.projectId, "Планирование разработки " + tag, "документация редактора"),
      b = await create(jwt, f.projectId, "Ещё " + tag);
    expect((await read(jwt, "документации", { projectId: f.projectId })).items.map((x) => x.id)).toEqual([
      a.id,
    ]);
    expect((await read(jwt, a.key)).items[0]?.id).toBe(a.id);
    expect((await read(jwt, a.key.replace("-", "‑"))).items[0]?.id).toBe(a.id);
    const number = a.key.split("-").at(-1)!;
    if (number.length >= 2) expect((await read(jwt, number)).items[0]?.id).toBe(a.id);
    expect(
      (await read(jwt, "Планировние", { projectId: f.projectId })).items.some((x) => x.id === a.id),
    ).toBe(true);
    const first = await read(jwt, tag, { limit: "1", projectId: f.projectId });
    expect(first.total).toBe(2);
    expect(first.items).toHaveLength(1);
    expect(first.nextOffset).toBe(1);
    const second = await read(jwt, tag, { limit: "1", offset: "1", projectId: f.projectId });
    expect(second.total).toBe(2);
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
    expect((await read(jwt, tag, { offset: "9", projectId: f.projectId })).total).toBe(2);
    expect((await read(jwt, "%%", { projectId: f.projectId })).total).toBe(0);
    expect((await request("/api/v1/search?q=x", jwt)).status).toBe(400);
    expect((await request("/api/v1/search?q=ok&limit=51", jwt)).status).toBe(400);
    expect((await request("/api/v1/search?q=ok&offset=1001", jwt)).status).toBe(400);
    expect(await schemaDrift(tasks, pool)).toEqual([]);
    expect(await schemaDrift(pages, pool)).toEqual([]);
    expect(await schemaDrift(pageSearchChunks, pool)).toEqual([]);
    expect(
      (
        await request(
          `/api/v1/tasks/${b.id}/lifecycle`,
          jwt,
          "POST",
          command({ action: "archive" }, b.version),
        )
      ).status,
    ).toBe(200);
    expect((await read(jwt, tag, { projectId: f.projectId })).total).toBe(1);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("ACL applies before titles, snippets, total and pagination; personal pages, deny, disabled and revoked session", async () => {
  const jwt = await token(),
    bob = await token("bob"),
    f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    hidden = await scratchProject([[FIXTURES.alice, "manager"]]),
    tag = "private" + randomUUID().replaceAll("-", "");
  const own = randomUUID(),
    others = randomUUID();
  try {
    await create(jwt, f.projectId, tag);
    await create(jwt, hidden.projectId, "SECRET " + tag, "secret snippet");
    await pool.query(
      "INSERT INTO pages(id,organization_id,owner_id,title) VALUES($1,$3,$4,$5),($2,$3,$6,$5)",
      [own, others, FIXTURES.organization, FIXTURES.bob, tag, FIXTURES.alice],
    );
    let result = await read(bob, tag);
    expect(result.total).toBe(2);
    expect(result.items.some((x) => x.id === own)).toBe(true);
    expect(JSON.stringify(result)).not.toContain("SECRET");
    expect(result.items.some((x) => x.id === others)).toBe(false);
    expect(
      (await request("/api/v1/search?" + new URLSearchParams({ q: tag, projectId: hidden.projectId }), bob))
        .status,
    ).toBe(404);
    await pool.query("UPDATE pages SET title=$2 WHERE id=$1", [f.pageId, tag]);
    expect((await read(bob, tag)).total).toBe(3);
    expect(
      (
        await request(
          `/api/v1/pages/${f.pageId}/commands`,
          jwt,
          "POST",
          command({ action: "move", projectId: hidden.projectId, parentId: null, beforeId: null }, 1),
        )
      ).status,
    ).toBe(201);
    expect((await read(bob, tag)).total).toBe(2);
    await pool.query(
      "UPDATE project_members SET denied=ARRAY['edit_fields'] WHERE project_id=$1 AND user_id=$2",
      [f.projectId, FIXTURES.bob],
    );
    expect((await read(bob, tag)).total).toBe(2);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.bob,
    ]);
    result = await read(bob, tag);
    expect(result.total).toBe(1);
    expect(result.items[0]?.id).toBe(own);
    await pool.query("UPDATE users SET account_type='external' WHERE id=$1", [FIXTURES.bob]);
    try {
      expect((await read(bob, tag)).total).toBe(0);
    } finally {
      await pool.query("UPDATE users SET account_type='internal' WHERE id=$1", [FIXTURES.bob]);
    }
    await pool.query("UPDATE users SET enabled=false WHERE id=$1", [FIXTURES.bob]);
    try {
      expect((await request("/api/v1/search?q=private", bob)).status).toBe(401);
    } finally {
      await pool.query("UPDATE users SET enabled=true WHERE id=$1", [FIXTURES.bob]);
    }
    const claims = JSON.parse(Buffer.from(bob.split(".")[1]!, "base64url").toString()) as {
      sid: string;
      exp: number;
    };
    await pool.query("INSERT INTO revoked_sessions(sid,expires_at) VALUES($1,to_timestamp($2))", [
      claims.sid,
      claims.exp,
    ]);
    try {
      expect((await request("/api/v1/search?q=private", bob)).status).toBe(401);
    } finally {
      await pool.query("DELETE FROM revoked_sessions WHERE sid=$1", [claims.sid]);
    }
  } finally {
    await pool.query("DELETE FROM pages WHERE id=ANY($1::uuid[])", [[own, others]]);
    await dropScratchProject(f.projectId);
    await dropScratchProject(hidden.projectId);
  }
});
test("durable document body is indexed, duplicate update stable, restore removes old terms and backfill is restartable", async () => {
  const jwt = await token(),
    f = await scratchProject([[FIXTURES.alice, "manager"]]),
    editor = collab(jwt, f.pageId),
    first = "initial" + randomUUID().replaceAll("-", ""),
    second = "changed" + randomUUID().replaceAll("-", "");
  const endpoint = `/api/v1/pages/${f.pageId}/versions`;
  const history = async () => DocumentVersionListSchema.parse(await (await request(endpoint, jwt)).json());
  try {
    await waitFor(async () => editor.provider.isSynced);
    const large = Array.from({ length: 100000 }, (_, i) => i.toString(36).padStart(5, "0")).join(" ");
    // Respect the existing 256KiB collaboration frame bound; accumulate a large valid document.
    for (let offset = 0; offset < large.length; offset += 100000) {
      insertDocumentProbe(editor.document, large.slice(offset, offset + 100000));
      await waitFor(async () => !editor.provider.hasUnsyncedChanges);
      await durable(editor.provider);
    }
    insertDocumentProbe(editor.document, first);
    await waitFor(async () => !editor.provider.hasUnsyncedChanges);
    await durable(editor.provider);
    expect((await read(jwt, first)).items[0]?.id).toBe(f.pageId);
    const seq = (await history()).contentSeq;
    const snapshot = await request(endpoint + "/commands", jwt, "POST", {
      commandId: randomUUID(),
      expectedContentSeq: seq,
      payload: { action: "snapshot", name: "Поиск" },
    });
    expect(snapshot.status).toBe(201);
    const saved = DocumentVersionResultSchema.parse(await snapshot.json());
    insertDocumentProbe(editor.document, second);
    await waitFor(async () => !editor.provider.hasUnsyncedChanges);
    await durable(editor.provider);
    expect((await read(jwt, second)).total).toBe(1);
    const restore = {
      commandId: randomUUID(),
      expectedContentSeq: (await history()).contentSeq,
      payload: { action: "restore", snapshotId: saved.snapshotId },
    };
    expect((await request(endpoint + "/commands", jwt, "POST", restore)).status).toBe(201);
    expect((await request(endpoint + "/commands", jwt, "POST", restore)).status).toBe(201);
    expect((await read(jwt, second)).total).toBe(0);
    expect((await read(jwt, first)).total).toBe(1);
    await pool.query("UPDATE pages SET search_body='',search_content_seq=NULL WHERE id=$1", [f.pageId]);
    await transaction(async (c) => {
      await lockDocument(c, f.pageId);
      const { document } = await loadDocument(c, f.pageId);
      try {
        await indexDocumentTextWithin(c, f.pageId, document);
        await indexDocumentTextWithin(c, f.pageId, document);
      } finally {
        document.destroy();
      }
    });
    expect((await read(jwt, first)).total).toBe(1);
  } finally {
    editor.close();
    await dropScratchProject(f.projectId);
  }
});
