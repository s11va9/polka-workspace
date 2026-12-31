import { randomUUID, createHash } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  DatabaseViewSchema,
  DatabaseViewListSchema,
  DatabaseViewDetailSchema,
  DatabaseViewDataSchema,
  DatabaseViewResultSchema,
  type DatabaseViewCreate,
  type DatabaseViewCommand,
  type DatabaseViewQuery,
  type DatabaseRecordCreate,
  type DatabaseRecordCommand,
  type Capability,
  type DatabaseQuery,
} from "@polka/contracts";
import { lockSession, journal } from "@polka/identity-port";
import { pageContextWithin, lockPageTreeWithin } from "../../documents/index.js";
import { assertVersion, emit, idempotent } from "../../../commands.js";
import {
  databaseContextWithin,
  databaseCardWithin,
  recordCards,
  createRecordWithin,
  changeRecordWithin,
} from "./database.use-case.js";
import { compileDatabaseQuery } from "../domain/dbviews.js";
import { conflict, missing } from "../domain/database.js";
import * as repo from "../infrastructure/database.repository.js";
type ViewRow = {
  id: string;
  organization_id: string;
  database_id: string;
  host_page_id: string;
  title: string;
  layout: "table" | "list" | "gallery";
  query: DatabaseQuery;
  version: number;
  archived: boolean;
};
const find = async (c: PoolClient, actor: Actor, id: string, write = false) =>
  (
    await c.query<ViewRow>(
      `SELECT * FROM database_views WHERE id=$1 AND organization_id=$2 ${write ? "FOR UPDATE" : "FOR SHARE"}`,
      [id, actor.organizationId],
    )
  ).rows[0];
const card = (row: ViewRow, host: Awaited<ReturnType<typeof pageContextWithin>>) =>
  DatabaseViewSchema.parse({
    id: row.id,
    databaseId: row.database_id,
    hostPageId: row.host_page_id,
    title: row.title,
    layout: row.layout,
    query: row.query,
    version: row.version,
    archived: row.archived,
    canManage: host.access.capabilities.includes("manage_structure"),
  });
async function guarded(c: PoolClient, actor: Actor, id: string, needed: Capability, write = false) {
  const initial = (
    await c.query<ViewRow>("SELECT * FROM database_views WHERE id=$1 AND organization_id=$2", [
      id,
      actor.organizationId,
    ])
  ).rows[0];
  if (!initial) return missing();
  const sourceId = (
    await c.query<{ source_page_id: string }>(
      "SELECT source_page_id FROM databases WHERE id=$1 AND organization_id=$2",
      [initial.database_id, actor.organizationId],
    )
  ).rows[0]?.source_page_id;
  if (!sourceId) return missing();
  // Caller holds tree shared for a query, exclusive for a command, before any Page/DB/View locks.
  let host: Awaited<ReturnType<typeof pageContextWithin>> | undefined;
  for (const pageId of [...new Set([sourceId, initial.host_page_id])].sort()) {
    const ctx = await pageContextWithin(
      c,
      actor,
      pageId,
      pageId === initial.host_page_id && needed !== "read" ? ["read", needed] : "read",
    );
    if (pageId === initial.host_page_id) host = ctx;
  }
  const source = await databaseContextWithin(c, actor, initial.database_id, "read"),
    row = await find(c, actor, id, write);
  if (!row) return missing();
  if (row.database_id !== initial.database_id || row.host_page_id !== initial.host_page_id)
    conflict("Источник представления изменился. Обновите страницу.");
  return { row, host: host!, source };
}
async function changed(
  c: PoolClient,
  actor: Actor,
  row: ViewRow,
  host: Awaited<ReturnType<typeof pageContextWithin>>,
  cid: string,
) {
  await journal(c, {
    organizationId: actor.organizationId,
    actor,
    action: "database.view_changed",
    objectType: "database",
    objectId: row.database_id,
    correlationId: cid,
  });
  const scopeId = (host.projectId ?? host.ownerId)!;
  await emit(
    c,
    actor,
    {
      eventType: host.projectId ? "page.changed" : "page.personal_changed",
      aggregateId: scopeId,
      aggregateVersion: row.version,
      scopeId,
      payload: host.projectId ? { projectId: scopeId } : { userId: scopeId },
    },
    cid,
  );
}
export async function listDatabaseViews(actor: Actor, hostPageId: string) {
  return transaction(async (c) => {
    await lockPageTreeWithin(c, actor, true);
    const host = await pageContextWithin(c, actor, hostPageId, "read");
    const rows = (
      await c.query<ViewRow>(
        "SELECT * FROM database_views WHERE host_page_id=$1 AND organization_id=$2 ORDER BY created_at,id FOR SHARE",
        [hostPageId, actor.organizationId],
      )
    ).rows;
    const access = new Map<string, boolean>(),
      cards = [];
    for (const row of rows) {
      if (!access.has(row.database_id)) {
        try {
          await databaseContextWithin(c, actor, row.database_id, "read");
          access.set(row.database_id, true);
        } catch (e) {
          if (e instanceof DomainError && [403, 404].includes(e.status)) access.set(row.database_id, false);
          else throw e;
        }
      }
      if (access.get(row.database_id)) cards.push(card(row, host));
    }
    await lockSession(c, actor);
    return DatabaseViewListSchema.parse(cards);
  });
}
export async function getDatabaseView(actor: Actor, id: string) {
  return transaction(async (c) => {
    await lockPageTreeWithin(c, actor, true);
    const { row, host, source } = await guarded(c, actor, id, "read");
    const result = DatabaseViewDetailSchema.parse({
      view: card(row, host),
      source: await databaseCardWithin(c, source.db, source.context),
    });
    await lockSession(c, actor);
    return result;
  });
}
export async function createDatabaseView(actor: Actor, input: DatabaseViewCreate) {
  return transaction(async (c) => {
    await lockPageTreeWithin(c, actor);
    const host = await pageContextWithin(c, actor, input.payload.hostPageId, ["read", "manage_structure"]),
      source = await databaseContextWithin(c, actor, input.payload.databaseId, "read");
    const result = await idempotent(
      c,
      actor,
      "database.view_create",
      input.commandId,
      input,
      DatabaseViewResultSchema,
      async () => {
        compileDatabaseQuery(input.payload.query, await repo.fields(c, source.db.id), []);
        const n = (
          await c.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM database_views WHERE host_page_id=$1",
            [host.id],
          )
        ).rows[0]!.n;
        if (n >= 50) conflict("До 50 представлений на странице");
        const id = randomUUID();
        await c.query(
          "INSERT INTO database_views(id,organization_id,database_id,host_page_id,title,layout,query) VALUES($1,$2,$3,$4,$5,$6,$7)",
          [
            id,
            actor.organizationId,
            source.db.id,
            host.id,
            input.payload.title,
            input.payload.layout,
            JSON.stringify(input.payload.query),
          ],
        );
        const row = (await find(c, actor, id))!;
        await changed(c, actor, row, host, input.commandId);
        return { id, version: 1 };
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
export async function changeDatabaseView(actor: Actor, id: string, input: DatabaseViewCommand) {
  return transaction(async (c) => {
    await lockPageTreeWithin(c, actor);
    const { row, host, source } = await guarded(c, actor, id, "manage_structure", true);
    const result = await idempotent(
      c,
      actor,
      "database.view_change",
      input.commandId,
      { id, ...input },
      DatabaseViewResultSchema,
      async () => {
        assertVersion(row.version, input.expectedVersion);
        compileDatabaseQuery(input.payload.query, await repo.fields(c, source.db.id), []);
        await c.query(
          "UPDATE database_views SET title=$2,layout=$3,query=$4,archived=$5,version=version+1 WHERE id=$1",
          [
            id,
            input.payload.title,
            input.payload.layout,
            JSON.stringify(input.payload.query),
            input.payload.archived,
          ],
        );
        await changed(c, actor, { ...row, version: row.version + 1 }, host, input.commandId);
        return { id, version: row.version + 1 };
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
export async function queryDatabaseView(actor: Actor, id: string, input: DatabaseViewQuery) {
  return transaction(async (c) => {
    await lockPageTreeWithin(c, actor, true);
    const { row, host, source } = await guarded(c, actor, id, "read");
    assertVersion(row.version, input.expectedViewVersion);
    if (row.archived) conflict("Представление в архиве");
    const fields = await repo.fields(c, source.db.id),
      query = input.query ?? row.query;
    const queryHash = createHash("sha256")
      .update(
        JSON.stringify({
          id: row.id,
          viewVersion: row.version,
          schemaVersion: source.db.version,
          archived: input.archived,
          query,
        }),
      )
      .digest("hex");
    if (input.cursor && input.cursor.queryHash !== queryHash)
      conflict("Фильтр или схема изменились. Начните выборку заново.");
    const parameters: unknown[] = [source.db.id, input.archived, input.cursor?.recordId ?? null],
      compiled = compileDatabaseQuery(query, fields, parameters);
    const result = (
      await c.query<{ rows: repo.RecordRow[]; total: number; anchor: boolean }>(
        `WITH matched AS MATERIALIZED (
   SELECT r.id,${compiled.projections} FROM database_records r JOIN pages p ON p.id=r.page_id
   WHERE r.database_id=$1 AND (p.archived_at IS NOT NULL)=$2 AND ${compiled.where}
  ), anchor AS MATERIALIZED (
    SELECT * FROM matched WHERE id=$3::uuid
  ), windowed AS (
    SELECT w.* FROM matched w LEFT JOIN anchor ON true
    WHERE $3::uuid IS NULL OR ${compiled.after}
    ORDER BY ${compiled.order} LIMIT 51
  ) SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'database_id',r.database_id,'page_id',r.page_id,'version',r.version,'values',r.values,'title',p.title,'page_version',p.version,'archived',p.archived_at IS NOT NULL) ORDER BY ${compiled.order}) FROM windowed w JOIN database_records r ON r.id=w.id JOIN pages p ON p.id=r.page_id),'[]') AS rows,
  (SELECT count(*)::int FROM matched) AS total,($3::uuid IS NULL OR EXISTS(SELECT 1 FROM anchor)) AS anchor`,
        parameters,
      )
    ).rows[0]!;
    if (!result.anchor)
      conflict("Строка курсора изменилась или больше не входит в фильтр. Обновите представление.");
    const rows = result.rows,
      records = await recordCards(c, actor, rows.slice(0, 50), source.context, fields);
    const response = DatabaseViewDataSchema.parse({
      view: card(row, host),
      source: await databaseCardWithin(c, source.db, source.context),
      page: { records, total: result.total, schemaVersion: source.db.version },
      nextCursor: rows.length > 50 ? { recordId: rows[49]!.id, queryHash } : null,
    });
    await lockSession(c, actor);
    return response;
  });
}
export async function createViewRecord(actor: Actor, id: string, input: DatabaseRecordCreate) {
  return transaction(async (c) => {
    await lockPageTreeWithin(c, actor);
    const { row } = await guarded(c, actor, id, "read");
    if (row.archived) conflict("Представление в архиве");
    const result = await createRecordWithin(c, actor, row.database_id, input);
    await lockSession(c, actor);
    return result;
  });
}
export async function changeViewRecord(
  actor: Actor,
  id: string,
  recordId: string,
  input: DatabaseRecordCommand,
) {
  return transaction(async (c) => {
    await lockPageTreeWithin(c, actor);
    const { row } = await guarded(c, actor, id, "read");
    if (row.archived) conflict("Представление в архиве");
    const result = await changeRecordWithin(c, actor, row.database_id, recordId, input);
    await lockSession(c, actor);
    return result;
  });
}
