import { journal } from "@polka/identity-port/journal";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, SYSTEM_ACTOR } from "@polka/kernel";
import {
  z,
  EventSchema,
  RecurrenceConfigSchema,
  RecurrencePatternSchema,
  WorkTemplateApplySchema,
  type RecurrenceConfig,
  type RecurrencePattern,
} from "@polka/contracts";
import { previewRecurrence } from "./pattern.js";
export type ScheduleRow = {
  id: string;
  organization_id: string;
  project_id: string;
  owner_id: string;
  name: string;
  template_id: string;
  revision_id: string;
  intent: unknown;
  pattern: unknown;
  state: "active" | "paused" | "suspended" | "completed" | "archived";
  next_at: Date | null;
  version: number;
  reason: string | null;
  created_at: Date;
};
export type OccurrenceRow = {
  id: string;
  schedule_id: string;
  instant: Date;
  local_date: string;
  schedule_version: number;
  template_id: string;
  revision_id: string;
  intent: unknown;
  state: "pending" | "completed" | "cancelled";
  capability_hash: string | null;
  lease_until: Date | null;
  generation: number;
  attempts: number;
  retry_at: Date;
  result: unknown;
  completed_at: Date | null;
};
export type RecurrenceClaim = { scheduleId: string; occurrenceId: string; token: string; generation: number };
export async function scheduleRow(c: PoolClient, id: string, lock = false) {
  return (
    await c.query<ScheduleRow>(`SELECT * FROM recurrence_schedules WHERE id=$1 ${lock ? "FOR UPDATE" : ""}`, [
      id,
    ])
  ).rows[0];
}
export async function occurrenceRow(c: PoolClient, id: string, lock = false) {
  return (
    await c.query<OccurrenceRow>(
      `SELECT *,local_date::text AS local_date FROM recurrence_occurrences WHERE id=$1 ${lock ? "FOR UPDATE" : ""}`,
      [id],
    )
  ).rows[0];
}
export function scheduleConfig(s: ScheduleRow): RecurrenceConfig {
  return RecurrenceConfigSchema.parse({
    name: s.name,
    templateId: s.template_id,
    payload: s.intent,
    pattern: s.pattern,
  });
}
export function capabilityHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
export async function assertCapability(
  c: PoolClient,
  s: ScheduleRow | undefined,
  o: OccurrenceRow | undefined,
  token: string,
) {
  const bad = () => new DomainError("invalid_capability", 401, "Разрешение запуска недействительно");
  if (
    !s ||
    !o ||
    o.schedule_id !== s.id ||
    !o.capability_hash ||
    !o.lease_until ||
    !/^[-_A-Za-z0-9]{43}$/.test(token)
  )
    throw bad();
  const hash = capabilityHash(token);
  if (!timingSafeEqual(Buffer.from(hash), Buffer.from(o.capability_hash))) throw bad();
  const now = (await c.query<{ now: Date }>("SELECT clock_timestamp() AS now")).rows[0]!.now;
  if (
    o.lease_until <= now ||
    s.version !== o.schedule_version ||
    o.state === "cancelled" ||
    (o.state !== "completed" && s.state !== "active")
  )
    throw bad();
}
// All paths lock schedule -> occurrence. Claims never hold any Project/User/Task lock.
async function systemTransition(
  c: PoolClient,
  s: ScheduleRow,
  state: ScheduleRow["state"],
  next: string | null,
  reason: string | null,
) {
  const row = (
    await c.query<ScheduleRow>(
      "UPDATE recurrence_schedules SET state=$2,next_at=$3,reason=$4,version=version+1 WHERE id=$1 RETURNING *",
      [s.id, state, next, reason],
    )
  ).rows[0]!;
  const cid = randomUUID();
  await journal(c, {
    organizationId: s.organization_id,
    actor: SYSTEM_ACTOR,
    action: "recurrence." + state,
    objectType: "project",
    objectId: s.project_id,
    correlationId: cid,
  });
  // Envelope actor denotes the registered delegation; the audit journal explicitly attributes SYSTEM.
  const event = EventSchema.parse({
    eventId: randomUUID(),
    eventType: "project.recurrences_changed",
    schemaVersion: 1,
    aggregateId: s.id,
    aggregateVersion: row.version,
    organizationId: s.organization_id,
    scopeId: s.project_id,
    actorId: s.owner_id,
    occurredAt: new Date().toISOString(),
    correlationId: cid,
    causationId: cid,
    payload: { projectId: s.project_id },
  });
  await c.query("INSERT INTO outbox_events(id,scope_id,event) VALUES($1,$2,$3)", [
    event.eventId,
    event.scopeId,
    JSON.stringify(event),
  ]);
}
export async function claimRecurrence(excludeScheduleIds: string[] = []): Promise<RecurrenceClaim | null> {
  return transaction(async (c) => {
    const s = (
      await c.query<ScheduleRow>(
        `SELECT s.* FROM recurrence_schedules s WHERE s.state='active' AND s.next_at<=clock_timestamp() AND NOT(s.id=ANY($1::uuid[])) AND NOT EXISTS(SELECT 1 FROM recurrence_occurrences o WHERE o.schedule_id=s.id AND o.instant=s.next_at AND o.state='pending' AND (o.lease_until>clock_timestamp() OR o.retry_at>clock_timestamp())) ORDER BY s.next_at,s.id FOR UPDATE OF s SKIP LOCKED LIMIT 1`,
        [excludeScheduleIds],
      )
    ).rows[0];
    if (!s) return null;
    let pattern;
    let occurrence;
    const instant = s.next_at!.toISOString();
    try {
      pattern = RecurrencePatternSchema.parse(s.pattern);
      occurrence = previewRecurrence(pattern, instant, 1)[0];
    } catch (e) {
      if (!(e instanceof DomainError || e instanceof z.ZodError)) throw e;
      await systemTransition(c, s, "suspended", s.next_at?.toISOString() ?? null, "invalid_intent");
      return null;
    }
    if (!occurrence || occurrence.instant !== instant) {
      await systemTransition(c, s, "suspended", s.next_at?.toISOString() ?? null, "invalid_intent");
      return null;
    }
    await c.query(
      `INSERT INTO recurrence_occurrences(id,schedule_id,instant,local_date,schedule_version,template_id,revision_id,intent) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(schedule_id,instant) DO NOTHING`,
      [
        randomUUID(),
        s.id,
        instant,
        occurrence.date,
        s.version,
        s.template_id,
        s.revision_id,
        JSON.stringify(s.intent),
      ],
    );
    const o = (
      await c.query<OccurrenceRow>(
        "SELECT * FROM recurrence_occurrences WHERE schedule_id=$1 AND instant=$2 FOR UPDATE",
        [s.id, instant],
      )
    ).rows[0]!;
    if (o.state !== "pending") {
      // A rule edit may revisit an already completed/cancelled instant; advance instead of duplicating it.
      const next = previewRecurrence(pattern, new Date(s.next_at!.getTime() + 1).toISOString(), 1)[0];
      await systemTransition(c, s, next ? "active" : "completed", next?.instant ?? null, null);
      return null;
    }
    if (o.attempts >= 8) {
      await systemTransition(c, s, "suspended", s.next_at?.toISOString() ?? null, "worker_failed");
      return null;
    }
    // Resume/configure cancels pending occurrences. A cancelled key is deliberately never resurrected.
    if (o.schedule_version !== s.version) throw new DomainError("stale_occurrence", 409, "Запуск устарел");
    const token = randomBytes(32).toString("base64url");
    await c.query(
      "UPDATE recurrence_occurrences SET capability_hash=$2,lease_until=clock_timestamp()+interval '60 seconds',generation=generation+1,attempts=attempts+1 WHERE id=$1",
      [o.id, capabilityHash(token)],
    );
    return { scheduleId: s.id, occurrenceId: o.id, token, generation: o.generation + 1 };
  });
}
export async function deferRecurrence(
  claim: RecurrenceClaim,
  blockedReason: "access_changed" | "invalid_intent" | null = null,
) {
  return transaction(async (c) => {
    const s = await scheduleRow(c, claim.scheduleId, true),
      o = await occurrenceRow(c, claim.occurrenceId, true);
    try {
      await assertCapability(c, s, o, claim.token);
    } catch (e) {
      if (e instanceof DomainError && e.code === "invalid_capability") return;
      throw e;
    }
    if (!s || !o || o.state !== "pending") return;
    if (blockedReason)
      await systemTransition(c, s, "suspended", s.next_at?.toISOString() ?? null, blockedReason);
    await c.query(
      "UPDATE recurrence_occurrences SET lease_until=NULL,capability_hash=NULL,retry_at=clock_timestamp()+make_interval(secs=>least(3600,15*power(2,least(attempts,8)))::integer) WHERE id=$1",
      [o.id],
    );
  });
}
// Fixed offset of the first occurrence, then civil days since DTSTART; no seconds/24h DST arithmetic.
export function occurrenceApply(o: OccurrenceRow, pattern: RecurrencePattern) {
  const payload = WorkTemplateApplySchema.shape.payload.parse(o.intent);
  const days =
    (Date.parse(o.local_date + "T00:00:00Z") - Date.parse(pattern.startDate + "T00:00:00Z")) / 86400000;
  return WorkTemplateApplySchema.parse({
    commandId: o.id,
    payload: { ...payload, dateOffsetDays: payload.dateOffsetDays + days },
  });
}
