import { randomUUID } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { lockSession } from "@polka/identity-port";
import {
  TimeCommandResultSchema,
  TimeEntrySchema,
  TimeEntriesSchema,
  ActiveTimerSchema,
  Id,
  z,
  type StartTimer,
  type TimerCommand,
  type CreateTimeEntry,
  type CorrectTimeEntry,
} from "@polka/contracts";
import { lockActor, journal } from "../../identity/index.js";
import { taskAccess, taskReference } from "../../tasks/index.js";
import { idempotent, assertVersion, emit } from "../../../commands.js";
import { timerSeconds, timeEnd } from "../domain/timetrack.js";
import * as repo from "../infrastructure/timetrack.repository.js";
const missing = () => new DomainError("not_found", 404, "Объект не найден");
const view = (r: repo.EntryRow) =>
  TimeEntrySchema.parse({
    id: r.id,
    taskId: r.task_id,
    projectId: r.project_id,
    authorId: r.author_id,
    timerId: r.timer_id,
    startedAt: r.started_at.toISOString(),
    endedAt: r.ended_at.toISOString(),
    durationSeconds: Number(r.duration_seconds),
    note: r.note,
    voided: r.voided,
    version: r.version,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  });
async function ownLock(c: PoolClient, actor: Actor) {
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["polka:time:" + actor.id]);
  await lockActor(c, actor);
}
async function audit(
  c: PoolClient,
  actor: Actor,
  commandId: string,
  action: string,
  objectType: "timer" | "time_entry",
  id: string,
  scopeId: string,
  before: unknown,
  after: unknown,
  reason?: string,
) {
  await c.query(
    "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    [
      randomUUID(),
      actor.organizationId,
      scopeId,
      actor.id,
      action,
      id,
      before ? JSON.stringify(before) : null,
      JSON.stringify(after),
    ],
  );
  await journal(c, {
    organizationId: actor.organizationId,
    actor,
    action,
    objectType,
    objectId: id,
    correlationId: commandId,
    ...(reason ? { reason } : {}),
  });
}
async function timerView(c: PoolClient, actor: Actor, r: repo.TimerRow) {
  return {
    id: r.id,
    version: r.version,
    startedAt: r.started_at.toISOString(),
    task: await taskReference(c, actor, r.task_id),
  };
}
export async function activeTimer(actor: Actor) {
  return transaction(async (c) => {
    await ownLock(c, actor);
    const r = await repo.active(c, actor.id);
    const result = ActiveTimerSchema.parse({
      serverNow: (await repo.clock(c)).toISOString(),
      timer: r ? await timerView(c, actor, r) : null,
    });
    await lockSession(c, actor);
    return result;
  });
}
export async function startTimer(actor: Actor, taskId: string, input: StartTimer) {
  return transaction(async (c) => {
    await ownLock(c, actor);
    const source = await taskAccess(c, actor, taskId, "edit_fields");
    const result = await idempotent(
      c,
      actor,
      "time.start",
      input.commandId,
      { taskId, ...input },
      TimeCommandResultSchema,
      async () => {
        if (await repo.active(c, actor.id))
          throw new DomainError(
            "conflict",
            409,
            "У вас уже есть активный таймер. Сначала остановите или отмените его.",
          );
        const id = randomUUID(),
          start = await repo.clock(c);
        await c.query(
          "INSERT INTO time_timers(id,organization_id,project_id,task_id,author_id,started_at) VALUES($1,$2,$3,$4,$5,$6)",
          [id, actor.organizationId, source.projectId, taskId, actor.id, start],
        );
        const r = (await repo.timer(c, actor.organizationId, actor.id, id))!;
        await audit(c, actor, input.commandId, "time.timer.started", "timer", id, source.projectId, null, {
          startedAt: start.toISOString(),
          version: 1,
        });
        await emit(
          c,
          actor,
          {
            eventType: "personal.changed",
            aggregateId: id,
            aggregateVersion: 1,
            scopeId: actor.id,
            payload: { userId: actor.id },
          },
          input.commandId,
        );
        return { timer: await timerView(c, actor, r), entry: null };
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
export async function commandTimer(actor: Actor, id: string, input: TimerCommand) {
  return transaction(async (c) => {
    await ownLock(c, actor);
    const r = await repo.timer(c, actor.organizationId, actor.id, id);
    if (!r) throw missing();
    // Cancellation affects only the actor's timer state and never publishes the former source.
    if (input.payload.action === "stop") await taskAccess(c, actor, r.task_id, "edit_fields");
    const result = await idempotent(
      c,
      actor,
      "time.timer",
      input.commandId,
      { id, ...input },
      TimeCommandResultSchema,
      async () => {
        assertVersion(r.version, input.expectedVersion);
        if (r.stopped_at || r.cancelled_at) throw new DomainError("conflict", 409, "Таймер уже завершён");
        const end = await repo.clock(c);
        let entry = null;
        if (input.payload.action === "stop") {
          const seconds = timerSeconds(r.started_at, end);
          const row = await repo.insertEntry(c, {
            id: randomUUID(),
            organizationId: actor.organizationId,
            projectId: r.project_id,
            taskId: r.task_id,
            authorId: actor.id,
            timerId: r.id,
            start: r.started_at,
            end,
            seconds,
            note: "",
          });
          entry = view(row);
          await audit(
            c,
            actor,
            input.commandId,
            "time.entry.created",
            "time_entry",
            row.id,
            r.project_id,
            null,
            entry,
          );
          await emit(
            c,
            actor,
            {
              eventType: "time.entry.created",
              aggregateId: row.id,
              aggregateVersion: 1,
              scopeId: r.project_id,
              payload: { taskId: r.task_id },
            },
            input.commandId,
          );
        }
        await c.query(
          `UPDATE time_timers SET ${input.payload.action === "stop" ? "stopped_at" : "cancelled_at"}=$2,version=version+1 WHERE id=$1`,
          [id, end],
        );
        await audit(
          c,
          actor,
          input.commandId,
          "time.timer." + (entry ? "stopped" : "cancelled"),
          "timer",
          id,
          entry ? r.project_id : actor.id,
          { version: r.version },
          { version: r.version + 1, endedAt: end.toISOString() },
        );
        await emit(
          c,
          actor,
          {
            eventType: "personal.changed",
            aggregateId: id,
            aggregateVersion: r.version + 1,
            scopeId: actor.id,
            payload: { userId: actor.id },
          },
          input.commandId,
        );
        return { timer: null, entry };
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
const Cursor = z.strictObject({ at: z.iso.datetime(), id: Id, taskId: Id, actorId: Id });
export async function taskTime(actor: Actor, taskId: string, cursor?: string) {
  return transaction(async (c) => {
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    await taskAccess(c, actor, taskId, "read");
    let after: z.infer<typeof Cursor> | undefined;
    if (cursor) {
      try {
        after = Cursor.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
      } catch {
        throw new DomainError("invalid_cursor", 400, "Некорректный курсор");
      }
      if (after.taskId !== taskId || after.actorId !== actor.id)
        throw new DomainError("invalid_cursor", 400, "Курсор другого списка");
    }
    const rows = await repo.list(c, taskId, after),
      selected = rows.slice(0, 50),
      last = selected.at(-1);
    const total = (
      await c.query<{ seconds: string; n: number }>(
        "SELECT coalesce(sum(duration_seconds) FILTER(WHERE NOT voided),0)::text AS seconds,count(*)::int AS n FROM time_entries WHERE task_id=$1",
        [taskId],
      )
    ).rows[0]!;
    return TimeEntriesSchema.parse({
      entries: selected.map(view),
      totalSeconds: total.seconds,
      totalEntries: total.n,
      nextCursor:
        rows.length > 50 && last
          ? Buffer.from(
              JSON.stringify({
                at: last.cursor_at ?? last.created_at.toISOString(),
                id: last.id,
                taskId,
                actorId: actor.id,
              }),
            ).toString("base64url")
          : null,
    });
  });
}
async function assertPast(c: PoolClient, end: Date) {
  if (end.getTime() > (await repo.clock(c)).getTime())
    throw new DomainError("invalid_time", 400, "Факт времени не может заканчиваться в будущем");
}
export async function createEntry(actor: Actor, taskId: string, input: CreateTimeEntry) {
  return transaction(async (c) => {
    await ownLock(c, actor);
    const source = await taskAccess(c, actor, taskId, "edit_fields");
    const result = await idempotent(
      c,
      actor,
      "time.entry.create",
      input.commandId,
      { taskId, ...input },
      TimeEntrySchema,
      async () => {
        await assertPast(c, timeEnd(input.payload.startedAt, input.payload.durationSeconds));
        const row = await repo.insertEntry(c, {
          id: randomUUID(),
          organizationId: actor.organizationId,
          projectId: source.projectId,
          taskId,
          authorId: actor.id,
          start: new Date(input.payload.startedAt),
          end: timeEnd(input.payload.startedAt, input.payload.durationSeconds),
          seconds: input.payload.durationSeconds,
          note: input.payload.note ?? "",
        });
        const entry = view(row);
        await audit(
          c,
          actor,
          input.commandId,
          "time.entry.created",
          "time_entry",
          row.id,
          source.projectId,
          null,
          entry,
        );
        await emit(
          c,
          actor,
          {
            eventType: "time.entry.created",
            aggregateId: row.id,
            aggregateVersion: row.version,
            scopeId: source.projectId,
            payload: { taskId },
          },
          input.commandId,
        );
        return entry;
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
export async function readEntry(actor: Actor, id: string) {
  return transaction(async (c) => {
    const r = await repo.entry(c, actor.organizationId, id);
    if (!r) throw missing();
    await taskAccess(c, actor, r.task_id, "read");
    await lockSession(c, actor);
    return view(r);
  });
}
export async function correctEntry(actor: Actor, id: string, input: CorrectTimeEntry) {
  return transaction(async (c) => {
    await ownLock(c, actor);
    const locator = await repo.entry(c, actor.organizationId, id);
    if (!locator || locator.author_id !== actor.id) throw missing();
    await taskAccess(c, actor, locator.task_id, "edit_fields");
    const r = (await repo.entry(c, actor.organizationId, id, true))!;
    const result = await idempotent(
      c,
      actor,
      "time.entry.correct",
      input.commandId,
      { id, ...input },
      TimeEntrySchema,
      async () => {
        assertVersion(r.version, input.expectedVersion);
        const p = input.payload,
          start = p.startedAt ?? r.started_at.toISOString(),
          seconds = p.durationSeconds ?? Number(r.duration_seconds),
          end = timeEnd(start, seconds);
        await assertPast(c, end);
        await c.query(
          "UPDATE time_entries SET started_at=$2,ended_at=$3,duration_seconds=$4,note=$5,voided=$6,version=version+1,updated_at=now() WHERE id=$1",
          [id, start, end, seconds, p.note ?? r.note, p.voided ?? r.voided],
        );
        const after = view((await repo.entry(c, actor.organizationId, id))!);
        await audit(
          c,
          actor,
          input.commandId,
          "time.entry.corrected",
          "time_entry",
          id,
          r.project_id,
          view(r),
          after,
          p.reason,
        );
        await emit(
          c,
          actor,
          {
            eventType: "time.entry.corrected",
            aggregateId: id,
            aggregateVersion: after.version,
            scopeId: r.project_id,
            payload: { taskId: r.task_id },
          },
          input.commandId,
        );
        return after;
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
