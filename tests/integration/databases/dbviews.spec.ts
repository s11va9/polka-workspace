import { randomUUID } from "node:crypto";
import { test, expect, afterAll } from "vitest";
import { pool, transaction } from "@polka/db";
import {
  DatabaseViewResultSchema,
  DatabaseViewDetailSchema,
  DatabaseViewDataSchema,
  DatabaseViewListSchema,
  DatabaseSourcesSchema,
  DatabaseSchema,
  DatabaseRecordResultSchema,
} from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
const empty = { title: "", conditions: [], sort: [] };
async function setup(jwt: string, page: string) {
  const r = await request("/api/v1/databases", jwt, "POST", {
    commandId: randomUUID(),
    payload: { sourcePageId: page, title: "Источник" },
  });
  expect(r.status).toBe(201);
  const id = (await r.json()).id as string;
  await request(`/api/v1/databases/${id}/commands`, jwt, "POST", {
    commandId: randomUUID(),
    expectedVersion: 1,
    payload: { action: "add", name: "Сумма", type: "number", options: [] },
  });
  const d = DatabaseSchema.parse(await (await request("/api/v1/databases/" + id, jwt)).json());
  return { id, field: d.properties[0]!, version: d.version };
}
async function view(
  jwt: string,
  databaseId: string,
  hostPageId: string,
  query: unknown = empty,
  layout = "table",
) {
  const input = {
      commandId: randomUUID(),
      payload: { databaseId, hostPageId, title: layout + randomUUID(), layout, query },
    },
    r = await request("/api/v1/database-views", jwt, "POST", input);
  expect(r.status).toBe(201);
  const v = DatabaseViewResultSchema.parse(await r.json());
  expect(await (await request("/api/v1/database-views", jwt, "POST", input)).json()).toEqual(v);
  return v.id;
}
const query = (
  jwt: string,
  id: string,
  cursor: unknown = null,
  override?: unknown,
  expectedViewVersion = 1,
) =>
  request(`/api/v1/database-views/${id}/query`, jwt, "POST", {
    expectedViewVersion,
    archived: false,
    cursor,
    ...(override ? { query: override } : {}),
  });
test("registry suggestions search readable sources before filtering and never expose another project", async () => {
  const home = await scratchProject([[FIXTURES.alice, "manager"]]);
  const privateHome = await scratchProject([[FIXTURES.eve, "manager"]]);
  try {
    const alice = await token(),
      eve = await token("eve");
    const own = await setup(alice, home.pageId),
      other = await setup(eve, privateHome.pageId);
    const search = (jwt: string, page: string, q: string) =>
      request("/api/v1/databases/sources?" + new URLSearchParams({ hostPageId: page, q }), jwt);
    const list = DatabaseSourcesSchema.parse(await (await search(alice, home.pageId, "Источник")).json());
    expect(list.items.map((row) => row.id)).toContain(own.id);
    expect(list.items.map((row) => row.id)).not.toContain(other.id);
    expect((await search(alice, privateHome.pageId, "Источник")).status).toBe(404);
    await request(`/api/v1/databases/${own.id}/commands`, alice, "POST", {
      commandId: randomUUID(),
      expectedVersion: own.version,
      payload: { action: "metadata", title: "Источник", archived: true },
    });
    const updated = DatabaseSourcesSchema.parse(await (await search(alice, home.pageId, "Источник")).json());
    expect(updated.items.map((row) => row.id)).not.toContain(own.id);
  } finally {
    await dropScratchProject(privateHome.projectId);
    await dropScratchProject(home.projectId);
  }
});
test("source and host guards precede metadata/count/retry; linked edits address one source Record", async () => {
  const source = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    host = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    bob = await token("bob"),
    eve = await token("eve");
  try {
    const d = await setup(jwt, source.pageId),
      a = await view(jwt, d.id, source.pageId),
      b = await view(jwt, d.id, host.pageId, empty, "gallery");
    const create = {
        commandId: randomUUID(),
        expectedSchemaVersion: d.version,
        payload: { title: "Общая запись", values: { [d.field.id]: 5 } },
      },
      r = await request(`/api/v1/database-views/${b}/records`, bob, "POST", create);
    expect(r.status).toBe(201);
    const record = DatabaseRecordResultSchema.parse(await r.json());
    expect(DatabaseViewDataSchema.parse(await (await query(jwt, a)).json()).page.records[0]!.id).toBe(
      record.id,
    );
    const edit = {
      commandId: randomUUID(),
      expectedVersion: 1,
      expectedSchemaVersion: d.version,
      payload: { action: "values", values: { [d.field.id]: 7 } },
    };
    expect(
      (await request(`/api/v1/database-views/${b}/records/${record.id}/commands`, bob, "POST", edit)).status,
    ).toBe(201);
    const result = DatabaseViewDataSchema.parse(await (await query(jwt, a)).json());
    expect(result.page.records[0]!.values[d.field.id]).toBe(7);
    expect(result.page.records[0]!.pageId).toBe(record.pageId);
    expect((await query(eve, b)).status).toBe(404);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      host.projectId,
      FIXTURES.bob,
    ]);
    expect((await query(bob, b)).status).toBe(404);
    expect((await request(`/api/v1/database-views/${b}/records`, bob, "POST", create)).status).toBe(404);
    // The independent source remains visible; host revoke must still deny the linked context.
    expect((await query(bob, a)).status).toBe(200);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      source.projectId,
      FIXTURES.bob,
    ]);
    await pool.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'member')", [
      host.projectId,
      FIXTURES.bob,
    ]);
    expect(
      DatabaseViewListSchema.parse(
        await (await request("/api/v1/database-views?hostPageId=" + host.pageId, bob)).json(),
      ),
    ).toEqual([]);
    expect(
      DatabaseViewListSchema.parse(
        await (await request(`/api/v1/database-views?hostPageId=${source.pageId}`, jwt)).json(),
      ),
    ).toHaveLength(1);
    expect((await request(`/api/v1/database-views/${b}`, bob)).status).toBe(404);
  } finally {
    await dropScratchProject(host.projectId);
    await dropScratchProject(source.projectId);
  }
});
test("independent typed queries/CAS, literal search, hidden field fails instead of widening", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    const d = await setup(jwt, f.pageId);
    for (const [name, n] of [
      ["100%_Идея", 2],
      ["Второе", 10],
      ["Пустое", null],
    ] as const) {
      const r = await request(`/api/v1/databases/${d.id}/records`, jwt, "POST", {
        commandId: randomUUID(),
        expectedSchemaVersion: d.version,
        payload: { title: name, values: n === null ? {} : { [d.field.id]: n } },
      });
      expect(r.status).toBe(201);
    }
    const filter = {
        ...empty,
        conditions: [{ propertyId: d.field.id, operator: "gte", value: 5 }],
        sort: [{ propertyId: d.field.id, direction: "desc" }],
      },
      a = await view(jwt, d.id, f.pageId, filter),
      b = await view(jwt, d.id, f.pageId, empty, "list");
    const result = DatabaseViewDataSchema.parse(await (await query(jwt, a)).json());
    expect(result.page.total).toBe(1);
    expect(result.page.records[0]!.values[d.field.id]).toBe(10);
    expect(DatabaseViewDataSchema.parse(await (await query(jwt, b)).json()).page.total).toBe(3);
    expect(
      DatabaseViewDataSchema.parse(await (await query(jwt, b, null, { ...empty, title: "%_" })).json()).page
        .total,
    ).toBe(1);
    const detail = DatabaseViewDetailSchema.parse(
        await (await request("/api/v1/database-views/" + a, jwt)).json(),
      ),
      payload = { title: "Изменённый", layout: "gallery", query: empty, archived: false };
    const updates = await Promise.all([
      request(`/api/v1/database-views/${a}/commands`, jwt, "POST", {
        commandId: randomUUID(),
        expectedVersion: 1,
        payload,
      }),
      request(`/api/v1/database-views/${a}/commands`, jwt, "POST", {
        commandId: randomUUID(),
        expectedVersion: 1,
        payload,
      }),
    ]);
    expect(updates.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await query(jwt, a)).status).toBe(409);
    expect(
      DatabaseViewDetailSchema.parse(await (await request("/api/v1/database-views/" + b, jwt)).json()).view
        .query,
    ).toEqual(empty);
    expect(detail.source.id).toBe(d.id);
    const hidden = await request(`/api/v1/databases/${d.id}/commands`, jwt, "POST", {
      commandId: randomUUID(),
      expectedVersion: d.version,
      payload: {
        action: "update",
        propertyId: d.field.id,
        name: "Сумма",
        archived: true,
        options: [],
        confirmAffected: 2,
      },
    });
    expect(hidden.status).toBe(201);
    expect((await query(jwt, b, null, filter)).status).toBe(400);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("one-snapshot count/pagination and cursor bound to source, query/view/schema with live anchor", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    const d = await setup(jwt, f.pageId);
    await transaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "polka:page-tree:" + FIXTURES.organization,
      ]);
      for (let i = 0; i < 51; i++) {
        const page = randomUUID();
        await c.query(
          "INSERT INTO pages(id,organization_id,project_id,parent_id,title) VALUES($1,$2,$3,$4,$5)",
          [page, FIXTURES.organization, f.projectId, f.pageId, "Запись " + i],
        );
        await c.query(
          "INSERT INTO database_records(id,database_id,organization_id,page_id,values) VALUES($1,$2,$3,$4,$5)",
          [randomUUID(), d.id, FIXTURES.organization, page, JSON.stringify({ [d.field.id]: i })],
        );
      }
    });
    const spec = { ...empty, sort: [{ propertyId: d.field.id, direction: "asc" }] },
      a = await view(jwt, d.id, f.pageId, spec),
      b = await view(jwt, d.id, f.pageId, spec);
    const first = DatabaseViewDataSchema.parse(await (await query(jwt, a)).json());
    expect(first.page.total).toBe(51);
    expect(first.page.records.map((r) => r.values[d.field.id])).toEqual(
      Array.from({ length: 50 }, (_, i) => i),
    );
    expect(first.nextCursor).toBeTruthy();
    const next = DatabaseViewDataSchema.parse(await (await query(jwt, a, first.nextCursor)).json());
    expect(next.page.records).toHaveLength(1);
    expect(next.page.records[0]!.values[d.field.id]).toBe(50);
    expect((await query(jwt, b, first.nextCursor)).status).toBe(409);
    expect((await query(jwt, a, first.nextCursor, { ...spec, title: "Другой фильтр" })).status).toBe(409);
    await pool.query("UPDATE database_records SET values='{}' WHERE database_id=$1", [d.id]);
    const mixed = {
      ...empty,
      sort: [
        { propertyId: d.field.id, direction: "desc" },
        { propertyId: null, direction: "asc" },
      ],
    };
    const head = DatabaseViewDataSchema.parse(await (await query(jwt, b, null, mixed)).json());
    const tail = DatabaseViewDataSchema.parse(await (await query(jwt, b, head.nextCursor, mixed)).json());
    expect(tail.page.records).toHaveLength(1);
    expect(new Set([...head.page.records, ...tail.page.records].map((record) => record.id)).size).toBe(51);
    const anchor = first.page.records[49]!;
    await pool.query("UPDATE pages SET archived_at=now(),archive_group=$2 WHERE id=$1", [
      anchor.pageId,
      randomUUID(),
    ]);
    expect((await query(jwt, a, first.nextCursor)).status).toBe(409);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("typed date/checkbox/multiselect filters preserve null, set equality and stable option IDs", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    jwt = await token();
  try {
    const d = await setup(jwt, f.pageId);
    let schema = DatabaseSchema.parse(await (await request("/api/v1/databases/" + d.id, jwt)).json());
    for (const [name, type, options] of [
      ["Дата", "date", []],
      ["Текст", "text", []],
      ["Проверено", "checkbox", []],
      ["Теги", "multiselect", ["A", "Б"]],
    ] as const) {
      const r = await request(`/api/v1/databases/${d.id}/commands`, jwt, "POST", {
        commandId: randomUUID(),
        expectedVersion: schema.version,
        payload: { action: "add", name, type, options },
      });
      expect(r.status).toBe(201);
      schema = DatabaseSchema.parse(await (await request("/api/v1/databases/" + d.id, jwt)).json());
    }
    const date = schema.properties.find((p) => p.type === "date")!,
      check = schema.properties.find((p) => p.type === "checkbox")!,
      multi = schema.properties.find((p) => p.type === "multiselect")!,
      choices = multi.options.map((o) => o.id);
    for (const [title, values] of [
      ["Заполнено", { [date.id]: "2024-02-29", [check.id]: false, [multi.id]: choices }],
      ["Пусто", {}],
    ] as const) {
      expect(
        (
          await request(`/api/v1/databases/${d.id}/records`, jwt, "POST", {
            commandId: randomUUID(),
            expectedSchemaVersion: schema.version,
            payload: { title, values },
          })
        ).status,
      ).toBe(201);
    }
    const id = await view(jwt, d.id, f.pageId);
    const text = schema.properties.find((p) => p.type === "text")!;
    const oversized = {
      ...empty,
      conditions: Array.from({ length: 10 }, () => ({
        propertyId: text.id,
        operator: "contains",
        value: "я".repeat(2000),
      })),
    };
    expect((await query(jwt, id, null, oversized)).status).toBe(400);
    const rejected = await request("/api/v1/database-views", jwt, "POST", {
      commandId: randomUUID(),
      payload: {
        databaseId: d.id,
        hostPageId: f.pageId,
        title: "Слишком большой запрос",
        layout: "table",
        query: oversized,
      },
    });
    expect(rejected.status).toBe(400);
    const filtered = async (propertyId: string, operator: string, value: unknown) => {
      const r = await query(jwt, id, null, { ...empty, conditions: [{ propertyId, operator, value }] });
      expect(r.status).toBe(200);
      return DatabaseViewDataSchema.parse(await r.json()).page;
    };
    expect((await filtered(date.id, "gte", "2024-02-28")).records.map((r) => r.title)).toEqual(["Заполнено"]);
    expect((await filtered(check.id, "eq", false)).records.map((r) => r.title)).toEqual(["Заполнено"]);
    expect((await filtered(check.id, "empty", null)).records.map((r) => r.title)).toEqual(["Пусто"]);
    expect((await filtered(multi.id, "eq", [...choices].reverse())).total).toBe(1);
    expect((await filtered(multi.id, "eq", [choices[0]])).total).toBe(0);
    expect((await filtered(multi.id, "contains", choices[0])).total).toBe(1);
    expect(
      (
        await query(jwt, id, null, {
          ...empty,
          conditions: [{ propertyId: date.id, operator: "gte", value: "2024-02-30" }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await query(jwt, id, null, {
          ...empty,
          conditions: [{ propertyId: check.id, operator: "gt", value: true }],
        })
      ).status,
    ).toBe(400);
  } finally {
    await dropScratchProject(f.projectId);
  }
});
test("host revoke while linked create waits for the tree lock denies before replay and leaves no record", async () => {
  const source = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    host = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]);
  const jwt = await token(),
    bob = await token("bob"),
    c = await pool.connect();
  let pending: Promise<Response> | undefined;
  try {
    const d = await setup(jwt, source.pageId),
      id = await view(jwt, d.id, host.pageId),
      cid = randomUUID();
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      "polka:page-tree:" + FIXTURES.organization,
    ]);
    pending = request(`/api/v1/database-views/${id}/records`, bob, "POST", {
      commandId: cid,
      expectedSchemaVersion: d.version,
      payload: { title: "Запрещённая запись", values: {} },
    });
    let waiting = false;
    for (let n = 0; n < 100; n++) {
      const r = await pool.query(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%pg_advisory_xact_lock(%'",
      );
      if (r.rows[0].n > 0) {
        waiting = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(waiting).toBe(true);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      host.projectId,
      FIXTURES.bob,
    ]);
    await c.query("COMMIT");
    expect((await pending).status).toBe(404);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM database_records WHERE database_id=$1", [d.id]))
        .rows[0].n,
    ).toBe(0);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM idempotency_records WHERE command_id=$1", [cid]))
        .rows[0].n,
    ).toBe(0);
  } finally {
    await c.query("ROLLBACK");
    c.release();
    if (pending) await pending;
    await dropScratchProject(host.projectId);
    await dropScratchProject(source.projectId);
  }
});
