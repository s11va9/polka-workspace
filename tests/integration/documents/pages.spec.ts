import { randomUUID } from "node:crypto";
import { test, expect, afterAll } from "vitest";
import { pool, schemaDrift } from "@polka/db";
import {
  PageCardSchema,
  PageChildrenSchema,
  PageResultSchema,
  PageReferencesSchema,
  type PageCommand,
  type PageCreate,
} from "@polka/contracts";
import { pages, pageLinks } from "../../../apps/api/src/modules/documents/infrastructure/schema.js";
import {
  token,
  request,
  command,
  scratchProject,
  dropScratchProject,
  withGlobalRole,
  collab,
  durable,
  persisted,
  insertDocumentProbe,
  waitFor,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
const create = async (
  jwt: string,
  projectId: string | null,
  parentId: string | null = null,
  title = "Страница " + randomUUID(),
) => {
  const input: PageCreate = command({ projectId, parentId, title, icon: "page", cover: "sand" });
  const r = await request("/api/v1/pages", jwt, "POST", input);
  expect(r.status).toBe(201);
  return PageResultSchema.parse(await r.json());
};
const get = async (jwt: string, id: string) =>
  PageCardSchema.parse(await (await request("/api/v1/pages/" + id, jwt)).json());
const edit = (
  jwt: string,
  id: string,
  version: number,
  payload: PageCommand["payload"],
  cid = randomUUID(),
) =>
  request(`/api/v1/pages/${id}/commands`, jwt, "POST", { commandId: cid, expectedVersion: version, payload });
const move = (projectId: string | null, parentId: string | null = null) => ({
  action: "move" as const,
  projectId,
  parentId,
  beforeId: null,
});
test.each([pages, pageLinks])("F022 schema matches applied SQL (%#)", async (table) => {
  expect(await schemaDrift(table, pool)).toEqual([]);
});
test("personal pages: owner only, no administrator bypass, current references/favorites", async () => {
  const alice = await token(),
    bob = await token("bob"),
    created = await create(alice, null);
  try {
    expect((await get(alice, created.id)).ownerId).toBe(FIXTURES.alice);
    expect((await request("/api/v1/pages/" + created.id, bob)).status).toBe(404);
    await withGlobalRole(FIXTURES.bob, "admin", async () =>
      expect((await request("/api/v1/pages/" + created.id, bob)).status).toBe(404),
    );
    expect(
      (
        await request(
          "/api/v1/pages",
          bob,
          "POST",
          command({
            projectId: null,
            parentId: created.id,
            title: "Secret child",
            icon: "page",
            cover: "none",
          }),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await request(
          "/api/v1/me/personal",
          bob,
          "POST",
          command({ kind: "page", id: created.id, action: "favorite" }),
        )
      ).status,
    ).toBe(404);
    const favorite = await request(
      "/api/v1/me/personal",
      alice,
      "POST",
      command({ kind: "page", id: created.id, action: "favorite" }),
    );
    expect(favorite.status).toBe(200);
    const items = (await (await request("/api/v1/me/personal", alice)).json()) as {
      id: string;
      projectId: string | null;
    }[];
    expect(items.find((i) => i.id === created.id)?.projectId).toBeNull();
    const before = PageChildrenSchema.parse(await (await request("/api/v1/pages", bob)).json());
    expect(before.pages.some((p) => p.id === created.id)).toBe(false);
  } finally {
    await pool.query("DELETE FROM personal_items WHERE kind='page' AND target_id=$1", [created.id]);
    await pool.query("DELETE FROM pages WHERE id=$1", [created.id]);
  }
});
test("tree move: version/CID, concurrent cycle rejection, direct SQL invariant and parent scope", async () => {
  const f = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member", { denied: ["edit_fields"] }],
      ],
      undefined,
      pool,
    ),
    alice = await token(),
    bob = await token("bob");
  try {
    const a = await create(alice, f.projectId),
      b = await create(alice, f.projectId),
      child = await create(alice, f.projectId, a.id);
    expect((await get(bob, a.id)).hasChildren).toBe(true);
    expect((await get(bob, a.id)).canEdit).toBe(false);
    expect(
      (await edit(bob, a.id, 1, { action: "metadata", title: "Denied", icon: "page", cover: "none" })).status,
    ).toBe(403);
    expect((await edit(alice, a.id, a.version, move(f.projectId, child.id))).status).toBe(409);
    const concurrent = await Promise.all([
      edit(alice, a.id, a.version, move(f.projectId, b.id)),
      edit(alice, b.id, b.version, move(f.projectId, a.id)),
    ]);
    expect(concurrent.map((r) => r.status).sort()).toEqual([201, 409]);
    // Independent SQL guard also rejects a final cyclic graph, including deferred batch updates.
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "UPDATE pages SET parent_id=CASE WHEN id=$1 THEN $2::uuid ELSE $1::uuid END WHERE id=ANY($3::uuid[])",
        [a.id, b.id, [a.id, b.id]],
      );
      await expect(c.query("COMMIT")).rejects.toMatchObject({ code: "23514" });
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
    const card = await get(alice, child.id),
      cid = randomUUID(),
      payload = {
        action: "metadata" as const,
        title: "Обновлённая страница",
        icon: "book" as const,
        cover: "forest" as const,
      };
    const first = await (await edit(alice, child.id, card.version, payload, cid)).json();
    expect(await (await edit(alice, child.id, card.version, payload, cid)).json()).toEqual(first);
    expect((await edit(alice, child.id, card.version, payload)).status).toBe(409);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.bob,
    ]);
    expect((await request("/api/v1/pages/" + child.id, bob)).status).toBe(404);
    await expect(
      pool.query("UPDATE pages SET project_id=NULL,owner_id=$2 WHERE id=$1", [child.id, FIXTURES.alice]),
    ).rejects.toMatchObject({ code: "23514" });
  } finally {
    await dropScratchProject(f.projectId, pool);
  }
});
test("cross-project subtree retains Yjs history, closes old sockets and hides revoked references", async () => {
  const from = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
      ],
      undefined,
      pool,
    ),
    to = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool),
    alice = await token(),
    bob = await token("bob");
  const a = await create(alice, from.projectId),
    child = await create(alice, from.projectId, a.id);
  const writer = collab(alice, a.id),
    reader = collab(bob, a.id);
  let revoked = false;
  reader.provider.on("close", () => {
    revoked = true;
  });
  try {
    await waitFor(async () => writer.provider.synced && reader.provider.synced);
    insertDocumentProbe(writer.document, "preserved");
    await durable(writer.provider);
    const before = (
      await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [a.id])
    ).rows[0].n;
    expect((await edit(alice, a.id, a.version, move(to.projectId))).status).toBe(201);
    await waitFor(async () => revoked);
    expect((await get(alice, child.id)).projectId).toBe(to.projectId);
    expect((await request("/api/v1/pages/" + a.id, bob)).status).toBe(404);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [a.id]))
        .rows[0].n,
    ).toBe(before);
    const doc = await persisted(a.id);
    try {
      expect(doc.getXmlFragment("default").toString()).toContain("preserved");
    } finally {
      doc.destroy();
    }
    expect((await edit(bob, a.id, 2, move(from.projectId))).status).toBe(404);
  } finally {
    writer.close();
    reader.close();
    await dropScratchProject(from.projectId, pool);
    await dropScratchProject(to.projectId, pool);
  }
});
test("links/backlinks apply source ACL before metadata; move to personal hides backlinks and linked targets", async () => {
  const shared = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
      ],
      undefined,
      pool,
    ),
    closed = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool),
    alice = await token(),
    bob = await token("bob");
  const target = await create(alice, shared.projectId),
    source = await create(alice, closed.projectId);
  try {
    expect(
      (await edit(alice, source.id, source.version, { action: "link", targetId: target.id, remove: false }))
        .status,
    ).toBe(201);
    expect(
      PageReferencesSchema.parse(
        await (await request(`/api/v1/pages/${target.id}/links`, alice)).json(),
      ).backlinks.map((b) => b.id),
    ).toContain(source.id);
    expect(
      PageReferencesSchema.parse(await (await request(`/api/v1/pages/${target.id}/links`, bob)).json())
        .backlinks,
    ).toEqual([]);
    expect((await edit(alice, source.id, 2, move(shared.projectId))).status).toBe(201);
    expect(
      PageReferencesSchema.parse(
        await (await request(`/api/v1/pages/${target.id}/links`, bob)).json(),
      ).backlinks.map((b) => b.id),
    ).toContain(source.id);
    expect((await edit(alice, source.id, 3, move(null))).status).toBe(201);
    expect(
      PageReferencesSchema.parse(await (await request(`/api/v1/pages/${target.id}/links`, bob)).json())
        .backlinks,
    ).toEqual([]);
  } finally {
    await pool.query("DELETE FROM pages WHERE id=$1", [source.id]);
    await dropScratchProject(shared.projectId, pool);
    await dropScratchProject(closed.projectId, pool);
  }
});
test("archive/restore does not restore a child archived independently earlier", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool),
    alice = await token();
  try {
    const root = await create(alice, f.projectId),
      child = await create(alice, f.projectId, root.id);
    expect((await edit(alice, child.id, 1, { action: "archive", archived: true })).status).toBe(201);
    expect((await edit(alice, root.id, 1, { action: "archive", archived: true })).status).toBe(201);
    expect((await edit(alice, root.id, 2, { action: "archive", archived: false })).status).toBe(201);
    expect((await get(alice, root.id)).archived).toBe(false);
    expect((await request("/api/v1/pages/" + child.id, alice)).status).toBe(404);
    expect((await edit(alice, child.id, 2, { action: "archive", archived: false })).status).toBe(201);
  } finally {
    await dropScratchProject(f.projectId, pool);
  }
});

test("children use a scoped keyset and bounded depth, including SQL rejection of a 17th level", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool),
    alice = await token();
  try {
    const ids = Array.from({ length: 110 }, (_, i) => ({ id: randomUUID(), position: (i + 2) * 1024 }));
    await pool.query(
      `INSERT INTO pages(id,organization_id,project_id,title,position) SELECT id,$2,$3,'Synthetic page',position FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,position bigint)`,
      [JSON.stringify(ids), FIXTURES.organization, f.projectId],
    );
    const first = PageChildrenSchema.parse(
      await (await request("/api/v1/pages?projectId=" + f.projectId, alice)).json(),
    );
    expect(first.pages).toHaveLength(100);
    expect(first.nextCursor).not.toBeNull();
    const second = PageChildrenSchema.parse(
      await (
        await request(`/api/v1/pages?projectId=${f.projectId}&cursor=${first.nextCursor}`, alice)
      ).json(),
    );
    expect(second.pages).toHaveLength(11);
    expect(new Set([...first.pages, ...second.pages].map((p) => p.id)).size).toBe(111);
    expect(
      (await request(`/api/v1/pages?projectId=${f.projectId}&cursor=${FIXTURES.page}`, alice)).status,
    ).toBe(404);
    let leaf = await create(alice, f.projectId);
    for (let depth = 1; depth < 16; depth++) leaf = await create(alice, f.projectId, leaf.id);
    expect(
      (
        await request(
          "/api/v1/pages",
          alice,
          "POST",
          command({ projectId: f.projectId, parentId: leaf.id, title: "17th", icon: "page", cover: "none" }),
        )
      ).status,
    ).toBe(409);
    await expect(
      pool.query(
        "INSERT INTO pages(id,organization_id,project_id,parent_id,title) VALUES($1,$2,$3,$4,'17th SQL')",
        [randomUUID(), FIXTURES.organization, f.projectId, leaf.id],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  } finally {
    await dropScratchProject(f.projectId, pool);
  }
});
