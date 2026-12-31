import { randomUUID } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import type { Actor } from "@polka/kernel";
import {
  DATABASE_LIMITS,
  DatabaseSchema,
  DatabaseListSchema,
  DatabaseSourcesSchema,
  DatabaseResultSchema,
  DatabaseRecordSchema,
  DatabaseRecordPageSchema,
  DatabaseRecordResultSchema,
  type DatabaseCreate,
  type DatabaseCommand,
  type DatabaseRecordCreate,
  type DatabaseRecordCommand,
  type DatabaseRecordsQuery,
  type DatabaseValues,
  type Capability,
} from "@polka/contracts";
import {
  journal,
  lockSession,
  memberAccess,
  people,
  lockActor,
  readableProjects,
} from "@polka/identity-port";
import {
  lockPageTreeWithin,
  pageContextWithin,
  createPageWithin,
  editPageWithin,
} from "../../documents/index.js";
import { assertVersion, emit, idempotent } from "../../../commands.js";
import { invalid, conflict, missing, uniqueNames, validateValues } from "../domain/database.js";
import * as repo from "../infrastructure/database.repository.js";
export async function databaseContextWithin(
  c: PoolClient,
  actor: Actor,
  id: string,
  needed: Capability,
  write = false,
) {
  // Source discovery contains no client-visible data. Page/account/project/member locks precede DB locks.
  const source = (
    await c.query<{ source_page_id: string }>(
      "SELECT source_page_id FROM databases WHERE id=$1 AND organization_id=$2",
      [id, actor.organizationId],
    )
  ).rows[0];
  if (!source) return missing();
  const context = await pageContextWithin(c, actor, source.source_page_id, needed);
  const db = await repo.find(c, actor.organizationId, id, write);
  if (!db) return missing();
  return { db, context };
}
export async function databaseCardWithin(
  c: PoolClient,
  db: repo.DatabaseRow,
  context: Awaited<ReturnType<typeof pageContextWithin>>,
) {
  const caps = context.access.capabilities;
  return DatabaseSchema.parse({
    id: db.id,
    sourcePageId: db.source_page_id,
    title: db.title,
    version: db.version,
    archived: db.archived,
    properties: await repo.fields(c, db.id),
    canEdit: !db.archived && caps.includes("edit_fields"),
    canCreate: !db.archived && caps.includes("create"),
    canManage: caps.includes("manage_structure"),
  });
}
async function changed(
  c: PoolClient,
  actor: Actor,
  db: repo.DatabaseRow,
  context: Awaited<ReturnType<typeof pageContextWithin>>,
  commandId: string,
  objectId = db.id,
  action = "database.changed",
  version = db.version,
) {
  await journal(c, {
    organizationId: actor.organizationId,
    actor,
    action,
    objectType: action.startsWith("record.") ? "database_record" : "database",
    objectId,
    correlationId: commandId,
  });
  // Existing page invalidation carries only a source scope ID; no schema names/values in outbox.
  const scopeId = (context.projectId ?? context.ownerId)!;
  await emit(
    c,
    actor,
    {
      eventType: context.projectId ? "page.changed" : "page.personal_changed",
      aggregateId: scopeId,
      aggregateVersion: version,
      scopeId,
      payload: context.projectId ? { projectId: scopeId } : { userId: scopeId },
    },
    commandId,
  );
}
async function personValues(
  c: PoolClient,
  actor: Actor,
  context: Awaited<ReturnType<typeof pageContextWithin>>,
  properties: Awaited<ReturnType<typeof repo.fields>>,
  values: DatabaseValues,
) {
  const ids = [
    ...new Set(
      properties.flatMap((p) =>
        p.type === "person" && typeof values[p.id] === "string" ? [values[p.id] as string] : [],
      ),
    ),
  ].sort();
  if (!ids.length) return;
  const accounts = new Set(
    (
      await c.query<{ id: string }>(
        "SELECT id FROM users WHERE organization_id=$1 AND id=ANY($2::uuid[]) AND enabled ORDER BY id FOR SHARE",
        [actor.organizationId, ids],
      )
    ).rows.map((r) => r.id),
  );
  const access = context.projectId ? await memberAccess(context.projectId, ids, c, true) : null;
  for (const id of ids)
    if (
      !accounts.has(id) ||
      (access
        ? !access.get(id)?.capabilities.includes("read") || access.get(id)?.role === "guest"
        : id !== actor.id)
    )
      invalid("Человек должен иметь доступ к источнику реестра");
}
export async function searchDatabaseSources(actor: Actor, hostPageId: string, query: string, offset: number) {
  return transaction(async (c) => {
    await lockPageTreeWithin(c, actor, true);
    const current = await lockActor(c, actor);
    const host = await pageContextWithin(c, current, hostPageId, ["read", "manage_structure"]);
    const readable = [...(await readableProjects(current, c)).keys()];
    const result = await c.query<{ id: string; title: string; pageTitle: string; scopeName: string }>(
      `SELECT d.id,d.title,p.title AS "pageTitle",coalesce(project.name, 'Личная полка') AS "scopeName"
         FROM databases d JOIN pages p ON p.id=d.source_page_id
         LEFT JOIN projects project ON project.id=p.project_id
        WHERE d.organization_id=$1 AND p.organization_id=$1 AND NOT d.archived AND p.archived_at IS NULL
          AND ((p.project_id IS NULL AND p.owner_id=$2)
               OR (p.project_id=ANY($3::uuid[]) AND project.archived_at IS NULL))
          AND (strpos(lower(d.title),lower($4))>0 OR strpos(lower(p.title),lower($4))>0)
        ORDER BY (p.id=$5) DESC,(p.project_id IS NOT DISTINCT FROM $6::uuid) DESC,lower(d.title),lower(p.title),d.id
        LIMIT 51 OFFSET $7`,
      [
        current.organizationId,
        current.accountType === "internal" ? current.id : null,
        readable,
        query,
        host.id,
        host.projectId,
        offset,
      ],
    );
    await lockSession(c, current);
    return DatabaseSourcesSchema.parse({
      items: result.rows.slice(0, 50),
      nextOffset: result.rows.length > 50 ? offset + 50 : null,
    });
  });
}
export async function listDatabases(actor: Actor, sourcePageId: string) {
  return transaction(async (c) => {
    const context = await pageContextWithin(c, actor, sourcePageId, "read");
    const rows = (
      await c.query<repo.DatabaseRow>(
        "SELECT * FROM databases WHERE source_page_id=$1 AND organization_id=$2 ORDER BY created_at,id FOR SHARE",
        [sourcePageId, actor.organizationId],
      )
    ).rows;
    const cards = [];
    for (const row of rows) cards.push(await databaseCardWithin(c, row, context));
    await lockSession(c, actor);
    return DatabaseListSchema.parse(cards);
  });
}
export async function getDatabase(actor: Actor, id: string) {
  return transaction(async (c) => {
    const { db, context } = await databaseContextWithin(c, actor, id, "read");
    const result = await databaseCardWithin(c, db, context);
    await lockSession(c, actor);
    return result;
  });
}
export async function createDatabase(actor: Actor, input: DatabaseCreate) {
  return transaction(async (c) => {
    await lockPageTreeWithin(c, actor);
    const context = await pageContextWithin(c, actor, input.payload.sourcePageId, "manage_structure");
    const result = await idempotent(
      c,
      actor,
      "database.create",
      input.commandId,
      input,
      DatabaseResultSchema,
      async () => {
        const count = (
          await c.query<{ n: number }>("SELECT count(*)::int AS n FROM databases WHERE source_page_id=$1", [
            context.id,
          ])
        ).rows[0]!.n;
        if (count >= DATABASE_LIMITS.databasesPerPage) conflict("На странице допускается до 50 реестров");
        const id = randomUUID();
        await c.query("INSERT INTO databases(id,organization_id,source_page_id,title) VALUES($1,$2,$3,$4)", [
          id,
          actor.organizationId,
          context.id,
          input.payload.title,
        ]);
        const db = (await repo.find(c, actor.organizationId, id))!;
        await changed(c, actor, db, context, input.commandId);
        return { id, version: 1 };
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
export async function changeDatabase(actor: Actor, id: string, input: DatabaseCommand) {
  return transaction(async (c) => {
    await lockPageTreeWithin(c, actor);
    const { db, context } = await databaseContextWithin(c, actor, id, "manage_structure", true);
    const result = await idempotent(
      c,
      actor,
      "database.change",
      input.commandId,
      { id, ...input },
      DatabaseResultSchema,
      async () => {
        assertVersion(db.version, input.expectedVersion);
        const p = input.payload,
          fields = await repo.fields(c, id);
        if (db.archived && p.action !== "metadata") conflict("Сначала восстановите реестр");
        if (p.action === "metadata")
          await c.query("UPDATE databases SET title=$2,archived=$3 WHERE id=$1", [id, p.title, p.archived]);
        if (p.action === "add") {
          if (fields.length >= 100 || fields.filter((f) => !f.archived).length >= 50)
            conflict("Достигнут предел полей: 50 активных, 100 всего");
          uniqueNames([...fields.filter((f) => !f.archived).map((f) => f.name), p.name]);
          uniqueNames(p.options);
          if (!["select", "multiselect"].includes(p.type) && p.options.length)
            invalid("Варианты доступны только полям выбора");
          const options = p.options.map((name) => ({ id: randomUUID(), name, archived: false }));
          await c.query(
            "INSERT INTO database_properties(id,database_id,name,type,position,options) VALUES($1,$2,$3,$4,$5,$6)",
            [randomUUID(), id, p.name, p.type, fields.length, JSON.stringify(options)],
          );
        }
        if (p.action === "update") {
          const f = fields.find((f) => f.id === p.propertyId);
          if (!f) return missing();
          if (!p.archived) {
            uniqueNames([...fields.filter((x) => !x.archived && x.id !== f.id).map((x) => x.name), p.name]);
            if (f.archived && fields.filter((x) => !x.archived).length >= 50)
              conflict("Не больше 50 активных полей");
          }
          if (!["select", "multiselect"].includes(f.type) && p.options.length)
            invalid("Варианты доступны только полям выбора");
          const supplied = p.options.flatMap((o) => (o.id ? [o.id] : []));
          if (
            new Set(supplied).size !== supplied.length ||
            supplied.length !== f.options.length ||
            f.options.some((o) => !supplied.includes(o.id))
          )
            invalid("Существующие варианты нужно сохранить; используйте скрытие");
          uniqueNames(p.options.filter((o) => !o.archived).map((o) => o.name));
          const removed = f.options
            .filter((o) => !o.archived && p.options.find((x) => x.id === o.id)?.archived)
            .map((o) => o.id);
          const destructive = (!f.archived && p.archived) || removed.length > 0;
          if (destructive && p.confirmAffected !== f.affectedRecords)
            conflict("Количество заполненных записей изменилось; обновите подтверждение скрытия");
          const options = p.options.map((o) => ({
            id: o.id ?? randomUUID(),
            name: o.name,
            archived: o.archived,
          }));
          await c.query("UPDATE database_properties SET name=$2,archived=$3,options=$4 WHERE id=$1", [
            f.id,
            p.name,
            p.archived,
            JSON.stringify(options),
          ]);
        }
        if (p.action === "order") {
          if (
            new Set(p.propertyIds).size !== fields.length ||
            p.propertyIds.length !== fields.length ||
            fields.some((f) => !p.propertyIds.includes(f.id))
          )
            invalid("Порядок должен содержать каждое поле один раз");
          await c.query(
            "UPDATE database_properties p SET position=x.position FROM jsonb_to_recordset($1) x(id uuid,position integer) WHERE p.id=x.id AND p.database_id=$2",
            [JSON.stringify(p.propertyIds.map((pid, position) => ({ id: pid, position }))), id],
          );
        }
        await c.query("UPDATE databases SET version=version+1 WHERE id=$1", [id]);
        await changed(c, actor, db, context, input.commandId, id, "database.schema_changed", db.version + 1);
        return { id, version: db.version + 1 };
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
export async function recordCards(
  c: PoolClient,
  actor: Actor,
  rows: repo.RecordRow[],
  context: Awaited<ReturnType<typeof pageContextWithin>>,
  fields: Awaited<ReturnType<typeof repo.fields>>,
) {
  const ids = [
    ...new Set(
      rows.flatMap((row) =>
        fields.flatMap((p) =>
          p.type === "person" && typeof row.values[p.id] === "string" ? [row.values[p.id] as string] : [],
        ),
      ),
    ),
  ];
  const names = await people(actor.organizationId, ids, c),
    access = context.projectId ? await memberAccess(context.projectId, ids, c) : null;
  const accounts = new Set(
    ids.length
      ? (
          await c.query<{ id: string }>(
            "SELECT id FROM users WHERE organization_id=$1 AND id=ANY($2::uuid[]) AND enabled",
            [actor.organizationId, ids],
          )
        ).rows.map((r) => r.id)
      : [],
  );
  return rows.map((row) => {
    const rowIds = [
      ...new Set(
        fields.flatMap((p) =>
          p.type === "person" && typeof row.values[p.id] === "string" ? [row.values[p.id] as string] : [],
        ),
      ),
    ];
    return DatabaseRecordSchema.parse({
      id: row.id,
      databaseId: row.database_id,
      pageId: row.page_id,
      title: row.title,
      version: row.version,
      pageVersion: row.page_version,
      archived: row.archived,
      values: row.values,
      people: rowIds.map((id) => ({
        id,
        name: names.get(id) ?? "Удалённая учётная запись",
        active:
          accounts.has(id) && (access ? !!access.get(id)?.capabilities.includes("read") : id === actor.id),
      })),
    });
  });
}
export async function listRecords(actor: Actor, id: string, input: DatabaseRecordsQuery) {
  return transaction(async (c) => {
    const { db, context } = await databaseContextWithin(c, actor, id, "read"),
      archived = input.archived === "true",
      fields = await repo.fields(c, id);
    if (
      input.cursor &&
      !(
        await c.query(
          repo.recordProjection + " WHERE r.database_id=$1 AND r.id=$2 AND (p.archived_at IS NOT NULL)=$3",
          [id, input.cursor, archived],
        )
      ).rowCount
    )
      return missing();
    const rows = (
      await c.query<repo.RecordRow>(
        repo.recordProjection +
          " WHERE r.database_id=$1 AND (p.archived_at IS NOT NULL)=$2 AND ($3::uuid IS NULL OR r.id>$3) ORDER BY r.id LIMIT 51",
        [id, archived, input.cursor ?? null],
      )
    ).rows;
    const total = (
      await c.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM database_records r JOIN pages p ON p.id=r.page_id WHERE r.database_id=$1 AND (p.archived_at IS NOT NULL)=$2",
        [id, archived],
      )
    ).rows[0]!.n;
    const cards = await recordCards(c, actor, rows.slice(0, 50), context, fields);
    await lockSession(c, actor);
    return DatabaseRecordPageSchema.parse({
      records: cards,
      nextCursor: rows.length > 50 ? rows[49]!.id : null,
      total,
      schemaVersion: db.version,
    });
  });
}
export async function createRecord(actor: Actor, id: string, input: DatabaseRecordCreate) {
  return transaction((c) => createRecordWithin(c, actor, id, input));
}
export async function createRecordWithin(
  c: PoolClient,
  actor: Actor,
  id: string,
  input: DatabaseRecordCreate,
) {
  await lockPageTreeWithin(c, actor);
  const { db, context } = await databaseContextWithin(c, actor, id, "create", true);
  if (db.archived) conflict("В архивном реестре нельзя создавать записи");
  const page = await createPageWithin(
    c,
    actor,
    {
      commandId: input.commandId,
      payload: {
        projectId: context.projectId,
        parentId: context.id,
        title: input.payload.title,
        icon: "page",
        cover: "none",
      },
    },
    {
      commandType: "database.record_create",
      fingerprint: { id, ...input },
      authorize: async () => null,
      initialize: async (pageId) => {
        assertVersion(db.version, input.expectedSchemaVersion);
        const count = (
          await c.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM database_records WHERE database_id=$1",
            [id],
          )
        ).rows[0]!.n;
        if (count >= 10000) conflict("Не больше 10000 записей в реестре");
        const fields = await repo.fields(c, id),
          values = validateValues(fields, input.payload.values);
        await personValues(c, actor, context, fields, values);
        const recordId = randomUUID();
        await c.query(
          "INSERT INTO database_records(id,database_id,organization_id,page_id,values) VALUES($1,$2,$3,$4,$5)",
          [recordId, id, actor.organizationId, pageId, JSON.stringify(values)],
        );
        await changed(c, actor, db, context, input.commandId, recordId, "record.created", 1);
      },
    },
  );
  const row = (
    await c.query<{ id: string }>("SELECT id FROM database_records WHERE page_id=$1 AND database_id=$2", [
      page.id,
      id,
    ])
  ).rows[0];
  if (!row) return missing();
  await lockSession(c, actor);
  return DatabaseRecordResultSchema.parse({ id: row.id, pageId: page.id, version: 1 });
}
export async function changeRecord(actor: Actor, id: string, recordId: string, input: DatabaseRecordCommand) {
  return transaction((c) => changeRecordWithin(c, actor, id, recordId, input));
}
export async function changeRecordWithin(
  c: PoolClient,
  actor: Actor,
  id: string,
  recordId: string,
  input: DatabaseRecordCommand,
) {
  await lockPageTreeWithin(c, actor);
  const { db, context } = await databaseContextWithin(
    c,
    actor,
    id,
    input.payload.action === "archive" ? "manage_structure" : "edit_fields",
    true,
  );
  if (db.archived) conflict("Сначала восстановите реестр");
  const row = await repo.record(c, id, recordId, true);
  if (!row) return missing();
  await pageContextWithin(
    c,
    actor,
    row.page_id,
    input.payload.action === "archive" ? "manage_structure" : "edit_fields",
    input.payload.action === "archive",
  );
  const result = await idempotent(
    c,
    actor,
    "database.record_change",
    input.commandId,
    { id, recordId, ...input },
    DatabaseRecordResultSchema,
    async () => {
      assertVersion(db.version, input.expectedSchemaVersion);
      assertVersion(row.version, input.expectedVersion);
      const p = input.payload;
      if (p.action === "values") {
        if (row.archived) conflict("Сначала восстановите запись");
        const fields = await repo.fields(c, id),
          values = validateValues(fields, p.values);
        await personValues(c, actor, context, fields, values);
        const next = { ...row.values, ...values };
        for (const [key, value] of Object.entries(next)) if (value === null) delete next[key];
        await c.query("UPDATE database_records SET values=$2 WHERE id=$1", [recordId, JSON.stringify(next)]);
      } else {
        const page = await pageContextWithin(
          c,
          actor,
          row.page_id,
          p.action === "archive" ? "manage_structure" : "edit_fields",
          p.action === "archive",
        );
        await editPageWithin(c, actor, row.page_id, {
          commandId: input.commandId,
          expectedVersion: p.expectedPageVersion,
          payload:
            p.action === "archive"
              ? { action: "archive", archived: p.archived }
              : { action: "metadata", title: p.title, icon: page.icon, cover: page.cover },
        });
      }
      await c.query("UPDATE database_records SET version=version+1 WHERE id=$1", [recordId]);
      await changed(c, actor, db, context, input.commandId, recordId, "record.updated", row.version + 1);
      return { id: recordId, pageId: row.page_id, version: row.version + 1 };
    },
  );
  await lockSession(c, actor);
  return result;
}
