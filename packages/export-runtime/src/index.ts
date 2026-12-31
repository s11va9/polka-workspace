import { randomUUID } from "node:crypto";
import { mkdtemp, open, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, SYSTEM_ACTOR, type Actor } from "@polka/kernel";
import {
  ExportRunSchema,
  exportNotes,
  type Language,
  type ExportTarget,
  type ExportRun,
} from "@polka/contracts";
import { accountLanguage, lockActor, lockSession, requireActiveProject, journal } from "@polka/identity-port";
import { requirePage } from "@polka/identity-port";
import { exportTasks } from "@polka/task-source/export";
import {
  exportDatabaseSource,
  exportDatabaseProperties,
  exportDatabaseRecords,
} from "@polka/database-source";
import { exportPageSource } from "@polka/document-storage/export";
import { loadDocument, lockDocument } from "@polka/document-storage";
import { documentJSON, legacyProbe } from "@polka/document-model";
import { csvLine, csvValue, exportLabels, markdownDocument, taskColumns } from "./format.js";
import type { ExportStore } from "./store.js";
export { exportStore, type ExportStore } from "./store.js";
export { csvCell, csvLine, markdownDocument } from "./format.js";
type Scope = {
  scope_project_id: string | null;
  scope_owner_id: string | null;
  source_page_id: string | null;
};
export type ExportRow = Scope & {
  id: string;
  organization_id: string;
  actor_id: string;
  target: ExportTarget;
  language: Language;
  state: ExportRun["state"];
  version: number;
  processed: number;
  bytes: string;
  created_at: Date;
  expires_at: Date;
  error: ExportRun["error"];
  warnings: string[];
  lease_token: string | null;
  lease_until: Date | null;
  artifact_key: string | null;
  attempts: number;
};
export function exportCard(row: ExportRow) {
  return ExportRunSchema.parse({
    id: row.id,
    version: row.version,
    target: row.target,
    language: row.language,
    state: row.expires_at.getTime() <= Date.now() ? "expired" : row.state,
    processed: row.processed,
    bytes: Number(row.bytes),
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    error: row.error,
    warnings: row.warnings,
  });
}
export async function findExport(c: PoolClient, actor: Actor, id: string, write = false) {
  const row = (
    await c.query<ExportRow>(
      `SELECT * FROM export_runs WHERE id=$1 AND actor_id=$2 AND organization_id=$3 ${write ? "FOR UPDATE" : ""}`,
      [id, actor.id, actor.organizationId],
    )
  ).rows[0];
  if (!row) throw new DomainError("not_found", 404, "Выгрузка не найдена");
  return row;
}
// The worker uses a finite 24h data export delegation, not a stored login token/session.
// Logout ends authenticated access, but does not cancel the already approved job; disable/revoke does.
// Same guard used at request, each bounded capture, publication, polling and authenticated download.
// A moved Page/Database cannot make a previously generated artifact readable in a different scope.
export async function exportScope(
  c: PoolClient,
  actor: Actor,
  target: ExportTarget,
  expected?: Scope,
): Promise<Scope> {
  const current = await lockActor(c, actor);
  let scope: Scope;
  if (target.kind === "project") {
    await requireActiveProject(current, target.id, ["read", "export"], c);
    scope = { scope_project_id: target.id, scope_owner_id: null, source_page_id: null };
  } else {
    const sourceId =
      target.kind === "page"
        ? target.id
        : (await exportDatabaseSource(c, actor.organizationId, target.id)).source_page_id;
    await requirePage(current, sourceId, ["read", "export"], c);
    const source = await exportPageSource(c, actor.organizationId, sourceId);
    if (source.project_id) await requireActiveProject(current, source.project_id, ["read", "export"], c);
    // Source row is locked by requirePage before the database source is resolved again.
    if (
      target.kind === "database" &&
      (await exportDatabaseSource(c, actor.organizationId, target.id, true)).source_page_id !== sourceId
    )
      throw new DomainError("access_changed", 409, "Источник выгрузки изменён");
    scope = {
      scope_project_id: source.project_id,
      scope_owner_id: source.owner_id,
      source_page_id: sourceId,
    };
  }
  if (
    expected &&
    (scope.scope_project_id !== expected.scope_project_id ||
      scope.scope_owner_id !== expected.scope_owner_id ||
      scope.source_page_id !== expected.source_page_id)
  )
    throw new DomainError("access_changed", 403, "Источник выгрузки изменён. Создайте новую выгрузку.");
  await lockSession(c, actor);
  return scope;
}
export async function insertExport(c: PoolClient, actor: Actor, target: ExportTarget, language?: Language) {
  const scope = await exportScope(c, actor, target);
  // Serialize admission without keeping this lock during actual export work.
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["exports:" + actor.organizationId]);
  const count = (
    await c.query<{ own: number; all: number }>(
      "SELECT count(*) FILTER(WHERE actor_id=$2)::int AS own,count(*)::int AS all FROM export_runs WHERE organization_id=$1 AND state IN ('queued','running') AND expires_at>now()",
      [actor.organizationId, actor.id],
    )
  ).rows[0]!;
  if (count.own >= 3 || count.all >= 30)
    throw new DomainError("export_busy", 429, "Дождитесь завершения текущих выгрузок");
  const row = (
    await c.query<ExportRow>(
      "INSERT INTO export_runs(id,organization_id,actor_id,target,scope_project_id,scope_owner_id,source_page_id,language) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
      [
        randomUUID(),
        actor.organizationId,
        actor.id,
        JSON.stringify(target),
        scope.scope_project_id,
        scope.scope_owner_id,
        scope.source_page_id,
        language ?? (await accountLanguage(c, actor)),
      ],
    )
  ).rows[0]!;
  await journal(c, {
    organizationId: actor.organizationId,
    actor,
    action: "export.requested",
    objectType: "export",
    objectId: row.id,
  });
  await c.query("SELECT pg_notify('polka_exports','')");
  return exportCard(row);
}
function delegated(row: ExportRow): Actor {
  return {
    id: row.actor_id,
    organizationId: row.organization_id,
    expiresAt: row.expires_at.getTime(),
    globalRole: "user",
    accountType: "internal",
  };
}
const MAX_BYTES = 256 * 1024 * 1024;
export function exportContentType(format: ExportTarget["format"]) {
  return format === "csv"
    ? "text/csv; charset=utf-8"
    : format === "json"
      ? "application/json; charset=utf-8"
      : "text/markdown; charset=utf-8";
}
export async function processExport(store: ExportStore): Promise<boolean> {
  const claimed = await transaction(async (c) => {
    const row = (
      await c.query<ExportRow>(
        "SELECT * FROM export_runs WHERE expires_at>now() AND attempts<3 AND (state='queued' OR state='running' AND lease_until<now()) ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1",
      )
    ).rows[0];
    if (!row) return null;
    return (
      await c.query<ExportRow>(
        "UPDATE export_runs SET state='running',lease_token=$2,lease_until=now()+interval '3 minutes',attempts=attempts+1,processed=0,bytes=0,error=NULL,version=version+1 WHERE id=$1 RETURNING *",
        [row.id, randomUUID()],
      )
    ).rows[0]!;
  });
  if (!claimed) return false;
  const run = claimed;
  const actor = delegated(run),
    key = `exports/${run.id}/${run.lease_token}`;
  let directory: string | undefined;
  let bytes = 0,
    processed = 0,
    first = true;
  let warnings: string[] = [];
  try {
    directory = await mkdtemp(join(tmpdir(), "polka-export-" + run.lease_token + "-"));
    const path = join(directory, "artifact");
    const file = await open(path, "wx", 0o600);
    try {
      async function write(text: string) {
        const buffer = Buffer.from(text);
        if (bytes + buffer.length > MAX_BYTES)
          throw new DomainError("limit_exceeded", 422, "Выгрузка превышает 256 МБ");
        await file.writeFile(buffer);
        bytes += buffer.length;
      }
      async function capture<T>(read: (c: PoolClient) => Promise<T>): Promise<T> {
        return transaction(async (c) => {
          // Document advisory lock precedes Page share lock, matching collab persistence and restoration.
          if (run.target.kind === "page") await lockDocument(c, run.target.id);
          await exportScope(c, actor, run.target, run);
          const live = await findExport(c, actor, run.id, true);
          if (
            live.state !== "running" ||
            live.lease_token !== run.lease_token ||
            !live.lease_until ||
            live.lease_until.getTime() <= Date.now() ||
            live.expires_at.getTime() <= Date.now()
          )
            throw new DomainError("export_stopped", 409, "Выгрузка остановлена");
          await c.query(
            "UPDATE export_runs SET lease_until=now()+interval '3 minutes',processed=$3,bytes=$4 WHERE id=$1 AND lease_token=$2",
            [run.id, run.lease_token, processed, bytes],
          );
          return read(c);
        });
      }
      if (run.target.kind === "page") {
        const pageId = run.target.id;
        const doc = await capture(async (c) => {
          const page = await exportPageSource(c, actor.organizationId, pageId);
          const loaded = await loadDocument(c, pageId);
          try {
            return {
              page,
              sequence: loaded.seq,
              ...markdownDocument(documentJSON(loaded.document, legacyProbe(loaded.document)), run.language),
            };
          } finally {
            loaded.document.destroy();
          }
        });
        // Title is converted through the same Markdown renderer, never interpolated as raw Markdown.
        await write(
          markdownDocument(
            {
              type: "doc",
              content: [
                { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: doc.page.title }] },
              ],
            },
            run.language,
          ).text +
            "\n" +
            doc.text,
        );
        warnings = doc.warnings;
        processed = 1;
      } else {
        const target = run.target;
        const meta = await capture(async (c) =>
          target.kind === "database"
            ? {
                source: await exportDatabaseSource(c, actor.organizationId, target.id),
                properties: await exportDatabaseProperties(c, target.id),
              }
            : null,
        );
        const columns =
          target.kind === "project"
            ? taskColumns
            : ["id", "pageId", "title", "version", ...(meta?.properties.map((p) => p.id) ?? [])];
        const labels = exportLabels(target.kind, run.language);
        const headings: Record<string, string> = labels.columns;
        const propertyNames = new Map(meta?.properties.map((p) => [p.id, p.name]));
        const headers = columns.map((key) => propertyNames.get(key) ?? headings[key]);
        warnings = [exportNotes.snapshot[run.language]];
        if (target.kind === "project") warnings.push(exportNotes.project[run.language]);
        await write(
          target.format === "csv"
            ? "\ufeff" + csvLine(headers)
            : JSON.stringify({
                schemaVersion: 1,
                kind: target.kind,
                language: run.language,
                labels,
                sourceId: target.id,
                startedAt: new Date().toISOString(),
                properties: meta?.properties,
                warnings,
              }).slice(0, -1) + ',"items":[',
        );
        let cursor: string | null = null;
        for (;;) {
          const batch = await capture(async (c) => {
            if (target.kind === "project") return exportTasks(c, target.id, cursor);
            const db = await exportDatabaseSource(c, actor.organizationId, target.id);
            if (db.version !== meta!.source.version)
              throw new DomainError("access_changed", 409, "Схема реестра изменилась во время выгрузки");
            return exportDatabaseRecords(c, target.id, run.source_page_id!, cursor);
          });
          if (!batch.length) break;
          for (const row of batch) {
            if (processed >= (target.kind === "project" ? 100000 : 10000))
              throw new DomainError("limit_exceeded", 422, "Превышен предел объектов выгрузки");
            const data = { ...row.data, capturedAt: new Date().toISOString() };
            if (target.format === "json") await write((first ? "" : ",") + JSON.stringify(data));
            else
              await write(
                csvLine(
                  columns.map((key) => {
                    const value = propertyNames.has(key)
                      ? (row.data.values as Record<string, unknown>)?.[key]
                      : row.data[key];
                    return csvValue(run.language, key, value);
                  }),
                ),
              );
            first = false;
            processed++;
          }
          cursor = batch.at(-1)!.id;
        }
        if (target.format === "json")
          await write('],"completedAt":' + JSON.stringify(new Date().toISOString()) + "}\n");
      }
    } finally {
      await file.close();
    }
    // Track every planned immutable key before I/O; crashed/abandoned uploads remain sweepable.
    await transaction(async (c) => {
      await exportScope(c, actor, run.target, run);
      const live = await findExport(c, actor, run.id, true);
      if (
        live.state !== "running" ||
        live.lease_token !== run.lease_token ||
        !live.lease_until ||
        live.lease_until.getTime() <= Date.now()
      )
        throw new DomainError("export_stopped", 409, "Выгрузка остановлена");
      await c.query("UPDATE export_runs SET lease_until=now()+interval '3 minutes' WHERE id=$1", [run.id]);
      await c.query("INSERT INTO export_artifacts(key,run_id) VALUES($1,$2)", [key, run.id]);
    });
    await store.put(key, path, bytes, exportContentType(run.target.format));
    await transaction(async (c) => {
      await exportScope(c, actor, run.target, run);
      const live = await findExport(c, actor, run.id, true);
      if (
        live.state !== "running" ||
        live.lease_token !== run.lease_token ||
        !live.lease_until ||
        live.lease_until.getTime() <= Date.now() ||
        live.expires_at.getTime() <= Date.now()
      )
        throw new DomainError("export_stopped", 409, "Выгрузка остановлена");
      const ready = (
        await c.query<ExportRow>(
          "UPDATE export_runs SET state='ready',artifact_key=$2,processed=$3,bytes=$4,warnings=$5,lease_until=NULL,version=version+1 WHERE id=$1 RETURNING *",
          [run.id, key, processed, bytes, JSON.stringify(warnings)],
        )
      ).rows[0]!;
      await journal(c, {
        organizationId: run.organization_id,
        actor,
        action: "export.ready",
        objectType: "export",
        objectId: run.id,
      });
      const event = {
        eventId: randomUUID(),
        eventType: "export.ready",
        schemaVersion: 1,
        aggregateId: run.id,
        aggregateVersion: ready.version,
        organizationId: run.organization_id,
        scopeId: run.actor_id,
        actorId: run.actor_id,
        occurredAt: new Date().toISOString(),
        correlationId: run.id,
        causationId: run.id,
        payload: { exportId: run.id },
      };
      await c.query("INSERT INTO outbox_events(id,scope_id,event) VALUES($1,$2,$3)", [
        event.eventId,
        event.scopeId,
        JSON.stringify(event),
      ]);
    });
  } catch (error) {
    const domain = error instanceof DomainError;
    const reason =
      domain && error.code === "limit_exceeded"
        ? "limit_exceeded"
        : domain && error.code !== "export_stopped"
          ? "access_changed"
          : "processing_failed";
    await transaction(async (c) => {
      const row = (
        await c.query<ExportRow>(
          "UPDATE export_runs SET state=CASE WHEN $3 OR attempts>=3 THEN 'failed' ELSE 'queued' END,error=$4,lease_until=NULL,version=version+1 WHERE id=$1 AND state='running' AND lease_token=$2 RETURNING *",
          [run.id, run.lease_token, domain, reason],
        )
      ).rows[0];
      if (row?.state === "failed")
        await journal(c, {
          organizationId: row.organization_id,
          actor: SYSTEM_ACTOR,
          action: "export.failed",
          objectType: "export",
          objectId: row.id,
        });
    });
    console.error("export_processing_failed", domain ? error.code : "storage_or_runtime");
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
  return true;
}
export async function cleanupExports(store: ExportStore) {
  await transaction(async (c) => {
    const expired = (
      await c.query<ExportRow>(
        "WITH due AS (SELECT id FROM export_runs WHERE expires_at<=now() AND state<>'expired' ORDER BY expires_at,id FOR UPDATE SKIP LOCKED LIMIT 100) UPDATE export_runs r SET state='expired',version=version+1 FROM due WHERE r.id=due.id RETURNING r.*",
      )
    ).rows;
    for (const r of expired)
      await journal(c, {
        organizationId: r.organization_id,
        actor: SYSTEM_ACTOR,
        action: "export.expired",
        objectType: "export",
        objectId: r.id,
      });
    const exhausted = (
      await c.query<ExportRow>(
        "WITH due AS (SELECT id FROM export_runs WHERE state='running' AND attempts>=3 AND lease_until<now() ORDER BY lease_until,id FOR UPDATE SKIP LOCKED LIMIT 100) UPDATE export_runs r SET state='failed',error='processing_failed',version=version+1 FROM due WHERE r.id=due.id RETURNING r.*",
      )
    ).rows;
    for (const row of exhausted)
      await journal(c, {
        organizationId: row.organization_id,
        actor: SYSTEM_ACTOR,
        action: "export.failed",
        objectType: "export",
        objectId: row.id,
      });
  });
  const keys = await transaction(
    async (c) =>
      (
        await c.query<{
          key: string;
        }>(`SELECT a.key FROM export_artifacts a JOIN export_runs r ON r.id=a.run_id
 WHERE (r.state IN ('failed','cancelled','expired') OR r.state='ready' AND a.key<>r.artifact_key
 OR r.state IN ('queued','running') AND a.key<>'exports/'||r.id||'/'||COALESCE(r.lease_token::text,''))
 AND (a.last_removed_at IS NULL OR a.last_removed_at<now()-interval '1 hour')
 ORDER BY a.last_removed_at NULLS FIRST,a.created_at LIMIT 50`)
      ).rows,
  );
  for (const item of keys) {
    await store.remove(item.key);
    await transaction((c) =>
      c.query("UPDATE export_artifacts SET last_removed_at=now() WHERE key=$1", [item.key]),
    );
    // Retain the key as a tombstone: repeated delete also catches a delayed abandoned PUT.
  }
}

export async function cleanupExportSpools() {
  for (const entry of await readdir(tmpdir(), { withFileTypes: true })) {
    const match =
      /^polka-export-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-[a-zA-Z0-9]+$/u.exec(
        entry.name,
      );
    if (!entry.isDirectory() || !match) continue;
    await transaction(async (c) => {
      // Recheck each token after enumerating files, protecting spools of newly claimed jobs.
      // Hold its row against lease renewal while removing the small private local directory.
      const row = (
        await c.query<{ lease_until: Date; expires_at: Date }>(
          "SELECT lease_until,expires_at FROM export_runs WHERE lease_token=$1 AND state='running' FOR SHARE",
          [match[1]],
        )
      ).rows[0];
      if (row && row.lease_until.getTime() > Date.now() && row.expires_at.getTime() > Date.now()) return;
      await rm(join(tmpdir(), entry.name), { recursive: true, force: true });
    });
  }
}
