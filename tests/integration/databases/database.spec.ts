import { randomUUID } from "node:crypto";
import { test, expect, afterAll } from "vitest";
import { pool, transaction } from "@polka/db";
import {
  DatabaseSchema,
  DatabaseResultSchema,
  DatabaseRecordResultSchema,
  DatabaseRecordPageSchema,
  PageCardSchema,
} from "@polka/contracts";
import {
  token,
  request,
  scratchProject,
  dropScratchProject,
  withGlobalRole,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
async function database(jwt: string, page: string) {
  const input = { commandId: randomUUID(), payload: { sourcePageId: page, title: "Реестр" } };
  const r = await request("/api/v1/databases", jwt, "POST", input);
  expect(r.status).toBe(201);
  const result = DatabaseResultSchema.parse(await r.json());
  expect(await (await request("/api/v1/databases", jwt, "POST", input)).json()).toEqual(result);
  return result.id;
}
async function get(jwt: string, id: string) {
  return DatabaseSchema.parse(await (await request("/api/v1/databases/" + id, jwt)).json());
}
const change = (jwt: string, id: string, version: number, payload: unknown, cid = randomUUID()) =>
  request(`/api/v1/databases/${id}/commands`, jwt, "POST", {
    commandId: cid,
    expectedVersion: version,
    payload,
  });
async function add(jwt: string, id: string, type: string, name = type, options: string[] = []) {
  const d = await get(jwt, id);
  expect((await change(jwt, id, d.version, { action: "add", name, type, options })).status).toBe(201);
  return (await get(jwt, id)).properties.find((f) => f.name === name)!;
}
const create = (jwt: string, id: string, version: number, values: unknown = {}, cid = randomUUID()) =>
  request(`/api/v1/databases/${id}/records`, jwt, "POST", {
    commandId: cid,
    expectedSchemaVersion: version,
    payload: { title: "Запись", values },
  });
async function records(jwt: string, id: string, archive = false, cursor?: string) {
  return DatabaseRecordPageSchema.parse(
    await (
      await request(
        `/api/v1/databases/${id}/records?archived=${archive}${cursor ? "&cursor=" + cursor : ""}`,
        jwt,
      )
    ).json(),
  );
}
const edit = (
  jwt: string,
  id: string,
  rid: string,
  version: number,
  schema: number,
  payload: unknown,
  cid = randomUUID(),
) =>
  request(`/api/v1/databases/${id}/records/${rid}/commands`, jwt, "POST", {
    commandId: cid,
    expectedVersion: version,
    expectedSchemaVersion: schema,
    payload,
  });
test("typed records, stable property/option identity, exact retries and non-destructive schema", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token();
  try {
    const id = await database(jwt, f.pageId),
      text = await add(jwt, id, "text"),
      number = await add(jwt, id, "number"),
      date = await add(jwt, id, "date"),
      select = await add(jwt, id, "select", "Статус", ["Идея", "Готово"]),
      multi = await add(jwt, id, "multiselect", "Метки", ["А", "Б"]),
      person = await add(jwt, id, "person"),
      checkbox = await add(jwt, id, "checkbox"),
      url = await add(jwt, id, "url");
    let d = await get(jwt, id);
    const values = {
        [text.id.toUpperCase()]: "Первое",
        [number.id]: 12.5,
        [date.id]: "2026-10-11",
        [select.id]: select.options[0]!.id.toUpperCase(),
        [multi.id]: multi.options.map((o) => o.id),
        [person.id]: FIXTURES.bob,
        [checkbox.id]: false,
        [url.id]: "https://example.test/path",
      },
      cid = randomUUID();
    const first = await create(jwt, id, d.version, values, cid);
    expect(first.status).toBe(201);
    const r = DatabaseRecordResultSchema.parse(await first.json());
    expect(await (await create(jwt, id, d.version, values, cid)).json()).toEqual(r);
    expect((await create(jwt, id, d.version, { [text.id]: "Другое" }, cid)).status).toBe(409);
    expect((await records(jwt, id)).records[0]!.values[select.id]).toBe(select.options[0]!.id);
    expect((await records(jwt, id)).records[0]!.people.find((p) => p.id === FIXTURES.bob)?.active).toBe(true);
    expect(
      (
        await change(jwt, id, d.version, {
          action: "update",
          propertyId: text.id,
          name: "Описание",
          archived: false,
          options: [],
          confirmAffected: 0,
        })
      ).status,
    ).toBe(201);
    d = await get(jwt, id);
    expect(d.properties.find((p) => p.name === "Описание")!.id).toBe(text.id);
    expect((await records(jwt, id)).records[0]!.values[text.id]).toBe("Первое");
    expect(
      (
        await change(jwt, id, d.version, {
          action: "update",
          propertyId: text.id,
          name: "Описание",
          archived: true,
          options: [],
          confirmAffected: 0,
        })
      ).status,
    ).toBe(409);
    const hide = {
      action: "update",
      propertyId: text.id,
      name: "Описание",
      archived: true,
      options: [],
      confirmAffected: 1,
    };
    expect((await change(jwt, id, d.version, hide)).status).toBe(201);
    d = await get(jwt, id);
    expect(
      (await edit(jwt, id, r.id, 1, d.version, { action: "values", values: { [text.id]: "Запрещено" } }))
        .status,
    ).toBe(400);
    expect((await records(jwt, id)).records[0]!.values[text.id]).toBe("Первое");
    expect((await change(jwt, id, d.version, { ...hide, archived: false })).status).toBe(201);
    d = await get(jwt, id);
    const renameOptions = select.options.map((o, i) => ({ ...o, name: i ? o.name : "Новая идея" }));
    expect(
      (
        await change(jwt, id, d.version, {
          action: "update",
          propertyId: select.id,
          name: "Этап",
          archived: false,
          options: renameOptions,
          confirmAffected: 1,
        })
      ).status,
    ).toBe(201);
    d = await get(jwt, id);
    expect(d.properties.find((p) => p.id === select.id)!.options[0]!.id).toBe(select.options[0]!.id);
    expect(
      (
        await change(jwt, id, d.version, {
          action: "update",
          propertyId: select.id,
          name: "Этап",
          archived: false,
          options: [],
          confirmAffected: 1,
        })
      ).status,
    ).toBe(400);
    const order = d.properties.map((p) => p.id).reverse();
    expect((await change(jwt, id, d.version, { action: "order", propertyIds: order })).status).toBe(201);
    expect((await get(jwt, id)).properties.map((p) => p.id)).toEqual(order);
    expect(
      (
        await change(jwt, id, (await get(jwt, id)).version, {
          action: "update",
          propertyId: text.id,
          name: "Описание",
          type: "number",
          archived: false,
          options: [],
          confirmAffected: 1,
        })
      ).status,
    ).toBe(400);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("invalid create rolls back Page, Record, CID, audit and outbox; source constraint survives moves", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    g = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    const id = await database(jwt, f.pageId),
      field = await add(jwt, id, "date"),
      d = await get(jwt, id),
      cid = randomUUID();
    const before = (
      await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM pages WHERE project_id=$1", [
        f.projectId,
      ])
    ).rows[0]!.n;
    expect((await create(jwt, id, d.version, { [field.id]: "2026-02-30" }, cid)).status).toBe(400);
    expect(
      (
        await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM pages WHERE project_id=$1", [
          f.projectId,
        ])
      ).rows[0]!.n,
    ).toBe(before);
    for (const [table, column] of [
      ["idempotency_records", "command_id"],
      ["outbox_events", "event->>'correlationId'"],
      ["audit_log", "correlation_id"],
    ]) {
      expect(
        (await pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${column}=$1`, [cid])).rows[0].n,
      ).toBe(0);
    }
    const ok = await create(jwt, id, d.version, { [field.id]: "2026-02-28" }, cid);
    expect(ok.status).toBe(201);
    const r = DatabaseRecordResultSchema.parse(await ok.json());
    const move = {
      commandId: randomUUID(),
      expectedVersion: 1,
      payload: { action: "move", projectId: f.projectId, parentId: null, beforeId: null },
    };
    expect((await request(`/api/v1/pages/${r.pageId}/commands`, jwt, "POST", move)).status).toBe(409);
    await expect(
      transaction(async (c) => {
        await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          "polka:page-tree:" + FIXTURES.organization,
        ]);
        await c.query("UPDATE pages SET parent_id=NULL WHERE id=$1", [r.pageId]);
      }),
    ).rejects.toMatchObject({ code: "23514", constraint: "database_record_source" });
    const page = PageCardSchema.parse(await (await request("/api/v1/pages/" + f.pageId, jwt)).json());
    expect(
      (
        await request(`/api/v1/pages/${f.pageId}/commands`, jwt, "POST", {
          ...move,
          commandId: randomUUID(),
          expectedVersion: page.version,
          payload: { ...move.payload, projectId: g.projectId, parentId: g.pageId },
        })
      ).status,
    ).toBe(201);
    expect((await records(jwt, id)).total).toBe(1);
    const moved = PageCardSchema.parse(await (await request("/api/v1/pages/" + r.pageId, jwt)).json());
    expect(moved.projectId).toBe(g.projectId);
    expect(moved.parentId).toBe(f.pageId);
  } finally {
    await dropScratchProject(g.projectId);
    await dropScratchProject(f.projectId);
  }
});
test("current source rights guard lists/counts/schema/retries, personal admin bypass absent", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member", { denied: ["manage_structure"] }],
    ]),
    jwt = await token(),
    bob = await token("bob"),
    eve = await token("eve");
  let personal: string | undefined;
  try {
    const id = await database(jwt, f.pageId),
      field = await add(jwt, id, "person"),
      d = await get(jwt, id);
    expect((await request("/api/v1/databases/" + id, bob)).status).toBe(200);
    expect(
      (await change(bob, id, d.version, { action: "add", name: "Нет", type: "text", options: [] })).status,
    ).toBe(403);
    expect((await create(jwt, id, d.version, { [field.id]: FIXTURES.eve })).status).toBe(400);
    for (const url of [
      "/api/v1/databases/" + id,
      `/api/v1/databases/${id}/records`,
      `/api/v1/databases?sourcePageId=${f.pageId}`,
    ])
      expect((await request(url, eve)).status).toBe(404);
    const cid = randomUUID();
    expect((await create(bob, id, d.version, {}, cid)).status).toBe(201);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.bob,
    ]);
    expect((await create(bob, id, d.version, {}, cid)).status).toBe(404);
    expect((await request(`/api/v1/databases/${id}/records`, bob)).status).toBe(404);
    const page = await request("/api/v1/pages", jwt, "POST", {
      commandId: randomUUID(),
      payload: { projectId: null, parentId: null, title: "Личный реестр", icon: "page", cover: "none" },
    });
    personal = (await page.json()).id;
    const pid = await database(jwt, personal!);
    await withGlobalRole(FIXTURES.bob, "admin", async () =>
      expect((await request("/api/v1/databases/" + pid, bob)).status).toBe(404),
    );
    await pool.query("UPDATE projects SET archived_at=now() WHERE id=$1", [f.projectId]);
    expect((await request(`/api/v1/databases/${id}/records`, jwt)).status).toBe(200);
    expect((await create(jwt, id, d.version)).status).toBe(403);
  } finally {
    if (personal) await pool.query("DELETE FROM pages WHERE id=$1", [personal]);
    await dropScratchProject(f.projectId);
  }
});
test("record CAS and exact concurrent CID; schema and value changes cannot cross silently", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    bob = await token("bob");
  try {
    const id = await database(jwt, f.pageId),
      field = await add(jwt, id, "number"),
      d = await get(jwt, id),
      cid = randomUUID();
    const creates = await Promise.all([
      create(jwt, id, d.version, { [field.id]: 1 }, cid),
      create(jwt, id, d.version, { [field.id]: 1 }, cid),
    ]);
    expect(creates.map((r) => r.status)).toEqual([201, 201]);
    const r = DatabaseRecordResultSchema.parse(await creates[0]!.json());
    expect(await creates[1]!.json()).toEqual(r);
    const updates = await Promise.all([
      edit(jwt, id, r.id, 1, d.version, { action: "values", values: { [field.id]: 2 } }),
      edit(bob, id, r.id, 1, d.version, { action: "values", values: { [field.id]: 3 } }),
    ]);
    expect(updates.map((r) => r.status).sort()).toEqual([201, 409]);
    const rename = change(jwt, id, d.version, {
      action: "update",
      propertyId: field.id,
      name: "Сумма",
      archived: true,
      options: [],
      confirmAffected: 1,
    });
    const write = edit(bob, id, r.id, 2, d.version, { action: "values", values: { [field.id]: 4 } });
    const both = await Promise.all([rename, write]);
    expect(both[0]!.status).toBe(201);
    expect([201, 409]).toContain(both[1]!.status);
    expect((await get(jwt, id)).properties[0]!.archived).toBe(true);
    expect([2, 3, 4]).toContain((await records(jwt, id)).records[0]!.values[field.id]);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("record and database archive/restore preserve values and Page identity; title CAS follows Page", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    const id = await database(jwt, f.pageId),
      field = await add(jwt, id, "text");
    let d = await get(jwt, id);
    const res = await create(jwt, id, d.version, { [field.id]: "Сохранить" });
    const r = DatabaseRecordResultSchema.parse(await res.json());
    expect(
      (
        await edit(jwt, id, r.id, 1, d.version, {
          action: "metadata",
          title: "Новая запись",
          expectedPageVersion: 1,
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await edit(jwt, id, r.id, 2, d.version, {
          action: "metadata",
          title: "Старое",
          expectedPageVersion: 1,
        })
      ).status,
    ).toBe(409);
    let row = (await records(jwt, id)).records[0]!;
    expect(row.title).toBe("Новая запись");
    const archiveCid = randomUUID(),
      payload = { action: "archive", archived: true, expectedPageVersion: row.pageVersion };
    expect((await edit(jwt, id, r.id, row.version, d.version, payload, archiveCid)).status).toBe(201);
    expect((await edit(jwt, id, r.id, row.version, d.version, payload, archiveCid)).status).toBe(201);
    expect((await records(jwt, id)).total).toBe(0);
    row = (await records(jwt, id, true)).records[0]!;
    expect(row.values[field.id]).toBe("Сохранить");
    expect(
      (
        await edit(jwt, id, r.id, row.version, d.version, {
          action: "archive",
          archived: false,
          expectedPageVersion: row.pageVersion,
        })
      ).status,
    ).toBe(201);
    expect((await records(jwt, id)).records[0]!.pageId).toBe(r.pageId);
    expect(
      (await change(jwt, id, d.version, { action: "metadata", title: d.title, archived: true })).status,
    ).toBe(201);
    d = await get(jwt, id);
    expect(d.canEdit).toBe(false);
    expect((await create(jwt, id, d.version)).status).toBe(409);
    expect(
      (await change(jwt, id, d.version, { action: "metadata", title: d.title, archived: false })).status,
    ).toBe(201);
    expect((await records(jwt, id)).records[0]!.values[field.id]).toBe("Сохранить");
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("pagination is source-bound; unknown/foreign fields, unsafe URLs and dates reject", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    const id = await database(jwt, f.pageId),
      url = await add(jwt, id, "url"),
      date = await add(jwt, id, "date"),
      d = await get(jwt, id);
    for (const values of [
      { [url.id.toUpperCase()]: "https://example.test/a", [url.id]: "https://example.test/b" },
      { [url.id]: "javascript:alert(1)" },
      { [url.id]: "https://a:b@example.test" },
      { [date.id]: "2026-02-30" },
      { [randomUUID()]: 1 },
    ])
      expect((await create(jwt, id, d.version, values)).status).toBe(400);
    await transaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "polka:page-tree:" + FIXTURES.organization,
      ]);
      for (let i = 0; i < 51; i++) {
        const page = randomUUID();
        await c.query(
          "INSERT INTO pages(id,organization_id,project_id,parent_id,title) VALUES($1,$2,$3,$4,$5)",
          [page, FIXTURES.organization, f.projectId, f.pageId, "Строка " + i],
        );
        await c.query(
          "INSERT INTO database_records(id,database_id,organization_id,page_id) VALUES($1,$2,$3,$4)",
          [randomUUID(), id, FIXTURES.organization, page],
        );
      }
    });
    const a = await records(jwt, id);
    expect(a.records).toHaveLength(50);
    expect(a.total).toBe(51);
    expect(a.nextCursor).toBeTruthy();
    const b = await records(jwt, id, false, a.nextCursor!);
    expect(b.records).toHaveLength(1);
    expect(b.nextCursor).toBeNull();
    expect(new Set([...a.records, ...b.records].map((r) => r.id)).size).toBe(51);
    expect((await request(`/api/v1/databases/${id}/records?cursor=${randomUUID()}`, jwt)).status).toBe(404);
  } finally {
    await dropScratchProject(f.projectId);
  }
});

test("retained archived fields and deleted-person references fit the total schema bound", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    const id = await database(jwt, f.pageId),
      values: Record<string, string> = {},
      page = randomUUID();
    await transaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "polka:page-tree:" + FIXTURES.organization,
      ]);
      for (let i = 0; i < 100; i++) {
        const key = randomUUID();
        values[key] = randomUUID();
        await c.query(
          "INSERT INTO database_properties(id,database_id,name,type,position,archived) VALUES($1,$2,$3,'person',$4,$5)",
          [key, id, "История " + i, i, i >= 50],
        );
      }
      await c.query(
        "INSERT INTO pages(id,organization_id,project_id,parent_id,title) VALUES($1,$2,$3,$4,'Историческая запись')",
        [page, FIXTURES.organization, f.projectId, f.pageId],
      );
      await c.query(
        "INSERT INTO database_records(id,database_id,organization_id,page_id,values) VALUES($1,$2,$3,$4,$5)",
        [randomUUID(), id, FIXTURES.organization, page, JSON.stringify(values)],
      );
    });
    const d = await get(jwt, id);
    expect(d.properties).toHaveLength(100);
    expect(d.properties.filter((p) => !p.archived)).toHaveLength(50);
    const row = (await records(jwt, id)).records[0]!;
    expect(Object.keys(row.values)).toHaveLength(100);
    expect(row.people).toHaveLength(100);
    expect(row.people.every((p) => !p.active && p.name === "Удалённая учётная запись")).toBe(true);
    expect(
      (await change(jwt, id, d.version, { action: "add", name: "Больше лимита", type: "text", options: [] }))
        .status,
    ).toBe(409);
    expect(
      (
        await create(
          jwt,
          id,
          d.version,
          Object.fromEntries(d.properties.slice(0, 51).map((p) => [p.id, FIXTURES.alice])),
        )
      ).status,
    ).toBe(400);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
