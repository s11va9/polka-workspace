import { createHash, randomUUID } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  FileRecordSchema,
  FileUploadTicketSchema,
  type FileRecord,
  type FileUploadIntent,
  type FileCompleteIntent,
} from "@polka/contracts";
import { PART_BYTES, type StoragePort, type FileContentType } from "@polka/file-storage";
import { requireProject, requireActiveProject, requirePage, journal } from "../../identity/index.js";
import { taskAccess } from "../../tasks/index.js";
import { emit, assertVersion } from "../../../commands.js";
type Row = {
  id: string;
  project_id: string | null;
  page_id: string | null;
  organization_id: string;
  task_id: string | null;
  actor_id: string;
  object_key: string;
  upload_id: string | null;
  filename: string;
  content_type: FileContentType;
  size: string;
  expected_sha256: string | null;
  state: FileRecord["state"];
  version: number;
  created_at: Date;
  rejection: FileRecord["rejection"];
  lease_token: string | null;
  lease_until: Date | null;
};
type Operation = {
  upload_id: string;
  fingerprint: string;
  result: unknown | null;
  error_code: string | null;
  error_status: number | null;
};
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const notFound = () => new DomainError("not_found", 404, "Вложение не найдено");
const busy = () => new DomainError("conflict", 409, "Загрузка ещё выполняется. Повторите ту же команду.");
const dto = (row: Row) =>
  FileRecordSchema.parse({
    id: row.id,
    projectId: row.project_id,
    pageId: row.page_id,
    taskId: row.task_id,
    uploadedBy: row.actor_id,
    filename: row.filename,
    contentType: row.content_type,
    size: Number(row.size),
    state: row.state,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    rejection: row.rejection,
  });
async function source(
  c: PoolClient,
  actor: Actor,
  projectId: string | null,
  taskId: string | null,
  write: boolean,
  pageId: string | null = null,
) {
  if (pageId) {
    await requirePage(actor, pageId, write ? "attach" : "read", c);
    const page = (
      await c.query<{ projectId: string | null }>('SELECT project_id AS "projectId" FROM pages WHERE id=$1', [
        pageId,
      ])
    ).rows[0]!;
    if (write && page.projectId) await requireActiveProject(actor, page.projectId, "attach", c);
    return;
  }
  if (!projectId) throw notFound();
  // Task's tree -> project -> board -> task order must precede the upload lock.
  if (taskId) {
    const task = await taskAccess(c, actor, taskId, write ? "attach" : "read");
    if (task.projectId !== projectId) throw notFound();
  } else if (write) await requireActiveProject(actor, projectId, "attach", c);
  else await requireProject(actor, projectId, "read", c);
}
async function find(c: PoolClient, actor: Actor, id: string, write: boolean, owner: boolean) {
  const row = (
    await c.query<Row>("SELECT u.* FROM uploads u WHERE u.id=$1 AND u.organization_id=$2", [
      id,
      actor.organizationId,
    ])
  ).rows[0];
  if (!row) throw notFound();
  await source(c, actor, row.project_id, row.task_id, write, row.page_id);
  if (owner && row.actor_id !== actor.id) throw notFound();
  return row;
}
async function commandLock(c: PoolClient, actor: Actor, type: string, id: string) {
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`${actor.id}:files.${type}:${id}`]);
}
async function operation(
  c: PoolClient,
  actor: Actor,
  type: string,
  commandId: string,
  hash: string,
  uploadId?: string,
) {
  const prior = (
    await c.query<Operation>(
      "SELECT * FROM upload_operations WHERE actor_id=$1 AND command_type=$2 AND command_id=$3 FOR UPDATE",
      [actor.id, type, commandId],
    )
  ).rows[0];
  if (prior && (prior.fingerprint !== hash || (uploadId && prior.upload_id !== uploadId)))
    throw new DomainError(
      "idempotency_conflict",
      409,
      "Идентификатор команды уже использован с другими данными",
    );
  return prior;
}
async function recordIntent(
  c: PoolClient,
  actor: Actor,
  type: string,
  commandId: string,
  hash: string,
  uploadId: string,
) {
  await c.query(
    "INSERT INTO upload_operations(actor_id,command_type,command_id,upload_id,fingerprint) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
    [actor.id, type, commandId, uploadId, hash],
  );
}
async function changed(c: PoolClient, actor: Actor, row: Row, commandId: string, action: string) {
  await c.query("SELECT pg_notify($1,'')", ["polka_file_jobs"]);
  await journal(c, {
    organizationId: actor.organizationId,
    actor,
    action,
    objectType: "upload",
    objectId: row.id,
    correlationId: commandId,
  });
  const page = row.page_id
    ? (
        await c.query<{ projectId: string | null }>(
          'SELECT project_id AS "projectId" FROM pages WHERE id=$1',
          [row.page_id],
        )
      ).rows[0]!
    : null;
  await emit(
    c,
    actor,
    {
      eventType: page ? (page.projectId ? "page.changed" : "page.personal_changed") : "file.updated",
      scopeId: page ? (page.projectId ?? actor.id) : row.project_id!,
      aggregateId: row.id,
      aggregateVersion: row.version,
      payload: page
        ? page.projectId
          ? { projectId: page.projectId }
          : { userId: actor.id }
        : { uploadId: row.id, taskId: row.task_id },
    },
    commandId,
  );
}
async function release(id: string, lease: string) {
  await transaction((c) =>
    c.query("UPDATE uploads SET lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2", [
      id,
      lease,
    ]),
  );
}
export async function startUpload(store: StoragePort, actor: Actor, intent: FileUploadIntent) {
  const input = intent.payload,
    hash = fingerprint(intent);
  const prepared = await transaction(async (c) => {
    await source(c, actor, input.projectId, input.taskId, true, input.pageId ?? null);
    await commandLock(c, actor, "start", intent.commandId);
    const prior = await operation(c, actor, "start", intent.commandId, hash);
    let row: Row;
    if (prior)
      row = (await c.query<Row>("SELECT * FROM uploads WHERE id=$1 FOR UPDATE", [prior.upload_id])).rows[0]!;
    else {
      // Serialize manifest reservations, not network requests. In-flight uploads count toward quota.
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "polka:files-quota:" + (input.pageId ?? input.projectId),
      ]);
      const used = Number(
        (
          await c.query<{ used: string }>(
            "SELECT coalesce(sum(size),0)::text AS used FROM uploads WHERE project_id IS NOT DISTINCT FROM $1 AND page_id IS NOT DISTINCT FROM $2 AND state NOT IN ('aborted','deleted')",
            [input.projectId, input.pageId ?? null],
          )
        ).rows[0]!.used,
      );
      if (used + input.size > 1024 * 1024 * 1024)
        throw new DomainError("quota_exceeded", 409, "Достигнут лимит вложений: 1 ГиБ");
      const id = randomUUID();
      row = (
        await c.query<Row>(
          "INSERT INTO uploads(id,project_id,task_id,actor_id,object_key,filename,content_type,size,state,expected_sha256,page_id,organization_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'preparing',$9,$10,$11) RETURNING *",
          [
            id,
            input.projectId,
            input.taskId,
            actor.id,
            `pending/${input.pageId ? "page/" + input.pageId : input.projectId}/${id}`,
            input.filename,
            input.contentType,
            input.size,
            input.sha256,
            input.pageId ?? null,
            actor.organizationId,
          ],
        )
      ).rows[0]!;
      await recordIntent(c, actor, "start", intent.commandId, hash, id);
      await changed(c, actor, row, intent.commandId, "file.upload_started");
    }
    if (row.state !== "preparing") return { row, lease: null };
    if (row.lease_until && row.lease_until > new Date()) throw busy();
    const lease = randomUUID();
    await c.query("UPDATE uploads SET lease_token=$2,lease_until=now()+interval '120 seconds' WHERE id=$1", [
      row.id,
      lease,
    ]);
    return { row, lease };
  });
  let row = prepared.row;
  if (prepared.lease) {
    let created: string | undefined,
      adopted = false;
    try {
      created = await store.create(row.object_key, row.content_type); // SQL transaction already committed.
      row = await transaction(async (c) => {
        await find(c, actor, row.id, true, true);
        const current = (await c.query<Row>("SELECT * FROM uploads WHERE id=$1 FOR UPDATE", [row.id]))
          .rows[0]!;
        if (current.state !== "preparing" || current.lease_token !== prepared.lease) throw busy();
        const ready = (
          await c.query<Row>(
            "UPDATE uploads SET upload_id=$2,state='pending',version=version+1,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=$1 RETURNING *",
            [row.id, created],
          )
        ).rows[0]!;
        await changed(c, actor, ready, intent.commandId, "file.parts_ready");
        return ready;
      });
      adopted = true;
    } finally {
      if (created && !adopted) await store.abort(row.object_key, created);
      await release(row.id, prepared.lease);
    }
  }
  const current = await transaction((c) => find(c, actor, row.id, true, true));
  const parts =
    current.state === "pending" && current.upload_id
      ? await store.ticket(current.object_key, current.upload_id, Number(current.size))
      : [];
  return FileUploadTicketSchema.parse({
    file: dto(current),
    partSize: PART_BYTES,
    expiresAt: new Date(Date.now() + 300000).toISOString(),
    parts,
  });
}
export async function completeUpload(
  store: StoragePort,
  actor: Actor,
  id: string,
  intent: FileCompleteIntent,
) {
  const hash = fingerprint({ id, ...intent });
  const prepared = await transaction(async (c) => {
    await find(c, actor, id, true, true);
    await commandLock(c, actor, "complete", intent.commandId);
    const prior = await operation(c, actor, "complete", intent.commandId, hash, id);
    if (prior?.error_code)
      throw new DomainError(prior.error_code, prior.error_status!, "Загрузка недоступна");
    if (prior?.result) return { result: FileRecordSchema.parse(prior.result) };
    const row = (await c.query<Row>("SELECT * FROM uploads WHERE id=$1 FOR UPDATE", [id])).rows[0]!;
    assertVersion(row.version, intent.expectedVersion);
    if (!["pending", "completing"].includes(row.state) || !row.upload_id) throw busy();
    if (row.lease_until && row.lease_until > new Date()) throw busy();
    if (
      intent.payload.parts.length !== Math.ceil(Number(row.size) / PART_BYTES) ||
      intent.payload.parts.some((p, i) => p.partNumber !== i + 1)
    )
      throw new DomainError("validation_error", 400, "Проверьте порядок и количество частей");
    await recordIntent(c, actor, "complete", intent.commandId, hash, id);
    const lease = randomUUID();
    await c.query(
      "UPDATE uploads SET state='completing',lease_token=$2,lease_until=now()+interval '120 seconds' WHERE id=$1",
      [id, lease],
    );
    return { row, lease };
  });
  if ("result" in prepared) return prepared.result;
  try {
    const object = await store.complete(
      prepared.row.object_key,
      prepared.row.upload_id!,
      intent.payload.parts,
    );
    const error = !object
      ? "conflict"
      : object.size !== Number(prepared.row.size)
        ? "validation_error"
        : null;
    if (error && object) await store.remove(prepared.row.object_key);
    const finished = await transaction(async (c) => {
      await find(c, actor, id, true, true);
      await commandLock(c, actor, "complete", intent.commandId);
      const current = (await c.query<Row>("SELECT * FROM uploads WHERE id=$1 FOR UPDATE", [id])).rows[0]!;
      if (current.state !== "completing" || current.lease_token !== prepared.lease) throw busy();
      const row = (
        await c.query<Row>(
          "UPDATE uploads SET state=$2,version=version+1,lease_token=NULL,lease_until=NULL,rejection=$3,updated_at=now() WHERE id=$1 RETURNING *",
          [id, error ? "aborted" : "pending_scan", error === "validation_error" ? "size" : null],
        )
      ).rows[0]!;
      const result = dto(row);
      await c.query(
        "UPDATE upload_operations SET result=$4,error_code=$5,error_status=$6 WHERE actor_id=$1 AND command_type='complete' AND command_id=$2 AND upload_id=$3",
        [
          actor.id,
          intent.commandId,
          id,
          error ? null : JSON.stringify(result),
          error,
          error ? (error === "conflict" ? 409 : 400) : null,
        ],
      );
      await changed(c, actor, row, intent.commandId, error ? "file.upload_aborted" : "file.scan_queued");
      return { result, error };
    });
    if (finished.error)
      throw new DomainError(
        finished.error,
        finished.error === "conflict" ? 409 : 400,
        "Размер или состояние загрузки не совпадают",
      );
    return finished.result;
  } finally {
    await release(id, prepared.lease);
  }
}

export async function mutateFile(
  actor: Actor,
  id: string,
  intent: import("@polka/contracts").FileMutationIntent,
  type: "abort" | "delete",
) {
  const hash = fingerprint({ id, ...intent });
  return transaction(async (c) => {
    const visible = await find(c, actor, id, true, false);
    if (visible.actor_id !== actor.id) {
      if (type === "abort") throw notFound();
      if (visible.page_id) await requirePage(actor, visible.page_id, "manage_structure", c);
      else if ((await requireProject(actor, visible.project_id!, "attach", c)).role !== "manager")
        throw notFound();
    }
    await commandLock(c, actor, type, intent.commandId);
    const prior = await operation(c, actor, type, intent.commandId, hash, id);
    if (prior?.result) return FileRecordSchema.parse(prior.result);
    const row = (await c.query<Row>("SELECT * FROM uploads WHERE id=$1 FOR UPDATE", [id])).rows[0]!;
    assertVersion(row.version, intent.expectedVersion);
    if (row.lease_until && row.lease_until > new Date()) throw busy();
    if (
      type === "abort" &&
      !["preparing", "pending", "completing", "pending_scan", "scanning", "aborting", "aborted"].includes(
        row.state,
      )
    )
      throw new DomainError("conflict", 409, "Завершённый файл можно удалить");
    if (["deleted", "aborted"].includes(row.state)) {
      await recordIntent(c, actor, type, intent.commandId, hash, id);
      await c.query(
        "UPDATE upload_operations SET result=$4 WHERE actor_id=$1 AND command_type=$2 AND command_id=$3",
        [actor.id, type, intent.commandId, JSON.stringify(dto(row))],
      );
      return dto(row);
    }
    const next = (
      await c.query<Row>(
        `UPDATE uploads SET state=$2,version=version+1,lease_token=NULL,lease_until=NULL,retry_at=NULL,updated_at=now() WHERE id=$1 RETURNING *`,
        [id, type === "abort" ? "aborting" : "deleting"],
      )
    ).rows[0]!;
    await recordIntent(c, actor, type, intent.commandId, hash, id);
    const result = dto(next);
    await c.query(
      "UPDATE upload_operations SET result=$4 WHERE actor_id=$1 AND command_type=$2 AND command_id=$3",
      [actor.id, type, intent.commandId, JSON.stringify(result)],
    );
    await changed(c, actor, next, intent.commandId, `file.${type}_requested`);
    return result;
  });
}
export async function getFile(actor: Actor, id: string) {
  return transaction(async (c) => dto(await find(c, actor, id, false, false)));
}
export async function listFiles(actor: Actor, projectId: string, taskId: string | null, cursor?: string) {
  return transaction(async (c) => {
    await source(c, actor, projectId, taskId, false);
    let after: Row | undefined;
    if (cursor) {
      after = (
        await c.query<Row>(
          "SELECT * FROM uploads WHERE id=$1 AND project_id=$2 AND task_id IS NOT DISTINCT FROM $3",
          [cursor, projectId, taskId],
        )
      ).rows[0];
      if (!after) throw new DomainError("validation_error", 400, "Некорректная страница вложений");
    }
    const rows = (
      await c.query<Row>(
        `SELECT * FROM uploads WHERE project_id=$1 AND task_id IS NOT DISTINCT FROM $2 AND state NOT IN ('aborted','deleted')
      AND ($3::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM uploads WHERE id=$3)) ORDER BY created_at DESC,id DESC LIMIT 51`,
        [projectId, taskId, after?.id ?? null],
      )
    ).rows;
    return { files: rows.slice(0, 50).map(dto), nextCursor: rows.length > 50 ? rows[49]!.id : null };
  });
}
let downloads = 0;
export async function downloadFile(store: StoragePort, actor: Actor, id: string) {
  if (downloads >= 4) throw new DomainError("busy", 503, "Скачивание занято. Повторите позже.");
  downloads++;
  try {
    const before = await transaction((c) => find(c, actor, id, false, false));
    if (before.state !== "available")
      throw new DomainError("conflict", 409, "Файл ещё не проверен или удалён");
    const bytes = await store.bytes(before.object_key);
    const after = await transaction((c) => find(c, actor, id, false, false));
    if (!after.expected_sha256 || createHash("sha256").update(bytes).digest("hex") !== after.expected_sha256)
      throw new DomainError("file_integrity", 503, "Файл временно недоступен");
    if (after.state !== "available" || after.version !== before.version)
      throw new DomainError("conflict", 409, "Файл уже изменён");
    return { file: dto(after), bytes };
  } finally {
    downloads--;
  }
}

export async function listPageFiles(actor: Actor, pageId: string, cursor?: string) {
  return transaction(async (c) => {
    await requirePage(actor, pageId, "read", c);
    const after = cursor
      ? (await c.query<Row>("SELECT * FROM uploads WHERE id=$1 AND page_id=$2", [cursor, pageId])).rows[0]
      : undefined;
    if (cursor && !after) throw new DomainError("validation_error", 400, "Некорректная страница вложений");
    const rows = (
      await c.query<Row>(
        `SELECT * FROM uploads WHERE page_id=$1 AND state NOT IN ('aborted','deleted')
      AND ($2::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM uploads WHERE id=$2)) ORDER BY created_at DESC,id DESC LIMIT 51`,
        [pageId, after?.id ?? null],
      )
    ).rows;
    return { files: rows.slice(0, 50).map(dto), nextCursor: rows.length > 50 ? rows[49]!.id : null };
  });
}
