import { randomUUID } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { requireActiveProject, lockActor, lockSession, journal } from "@polka/identity-port";
import {
  z,
  RecurrenceSchema,
  RecurrenceListSchema,
  RecurrenceHistorySchema,
  RecurrencePatternSchema,
  WorkTemplateResultSchema,
  type RecurrenceCreate,
  type RecurrenceCommand,
  type RecurrenceConfig,
} from "@polka/contracts";
import {
  scheduleRow,
  scheduleConfig,
  occurrenceRow,
  assertCapability,
  deferRecurrence,
  occurrenceApply,
  previewRecurrence,
  nextRecurrence,
  type ScheduleRow,
} from "@polka/automation-runtime";
import {
  guardWorkTemplateApplication,
  guardWorkTemplateReference,
  applyWorkTemplateWithin,
} from "./templates.use-case.js";
import { idempotent, assertVersion, emit } from "../../../commands.js";
const missing = () => new DomainError("not_found", 404, "Повторение недоступно");
async function access(c: PoolClient, a: Actor, s: ScheduleRow) {
  if (s.organization_id !== a.organizationId) throw missing();
  const p = await requireActiveProject(a, s.project_id, "read", c);
  try {
    await guardWorkTemplateReference(c, a, s.template_id);
  } catch (e) {
    // Only the owner's own stored configuration remains visible; no source snapshot/name is read.
    if (!(s.owner_id === a.id && e instanceof DomainError && [403, 404].includes(e.status))) throw e;
  }
  return p;
}
function card(s: ScheduleRow, a: Actor, manage: boolean) {
  return RecurrenceSchema.parse({
    ...scheduleConfig(s),
    id: s.id,
    projectId: s.project_id,
    ownerId: s.owner_id,
    version: s.version,
    state: s.state,
    nextAt: s.next_at?.toISOString() ?? null,
    reason: s.reason,
    canEdit: s.owner_id === a.id,
    canPause: s.owner_id === a.id || manage,
  });
}
async function validateIntent(
  c: PoolClient,
  a: Actor,
  projectId: string,
  config: RecurrenceConfig,
  cid: string,
) {
  const { row } = await guardWorkTemplateApplication(c, a, config.templateId, {
    commandId: cid,
    payload: config.payload,
  });
  if (row.kind === "task" ? config.payload.projectId !== projectId : row.project_id !== projectId)
    throw new DomainError(
      "invalid_intent",
      400,
      "Повторение должно принадлежать целевому проекту задачи или исходному проекту шаблона проекта",
    );
  // UTC midnight is not a local start: use a lower bound preceding all supported UTC offsets.
  const first = previewRecurrence(
    config.pattern,
    new Date(Date.parse(config.pattern.startDate + "T00:00:00Z") - 86400000).toISOString(),
    1,
  )[0];
  if (!first) throw new DomainError("invalid_intent", 400, "Расписание не содержит запусков");
  return first;
}
async function audit(c: PoolClient, a: Actor, s: ScheduleRow, cid: string, action: string) {
  await c.query(
    "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,after_data) VALUES($1,$2,$3,$4,$5,$6,$7)",
    [
      randomUUID(),
      a.organizationId,
      s.project_id,
      a.id,
      action,
      s.id,
      JSON.stringify({ version: s.version, state: s.state }),
    ],
  );
  await journal(c, {
    organizationId: a.organizationId,
    actor: a,
    action,
    objectType: "project",
    objectId: s.project_id,
    correlationId: cid,
  });
  await emit(
    c,
    a,
    {
      eventType: "project.recurrences_changed",
      aggregateId: action === "recurrence.executed" ? cid : s.id,
      aggregateVersion: action === "recurrence.executed" ? 1 : s.version,
      scopeId: s.project_id,
      payload: { projectId: s.project_id },
    },
    cid,
  );
}
export async function createRecurrence(a: Actor, projectId: string, input: RecurrenceCreate) {
  return transaction(async (c) => {
    await requireActiveProject(a, projectId, "create", c);
    const first = await validateIntent(c, a, projectId, input.payload, input.commandId);
    const result = await idempotent(
      c,
      a,
      "recurrence.create",
      input.commandId,
      { projectId, input },
      RecurrenceSchema,
      async () => {
        // Per-owner quota is serialized; the lock does not share the schedule/project lock order.
        await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          "polka:recurrence-quota:" + a.id,
        ]);
        if (
          (
            await c.query<{ n: number }>(
              "SELECT count(*)::integer AS n FROM recurrence_schedules WHERE owner_id=$1 AND state<>'archived'",
              [a.id],
            )
          ).rows[0]!.n >= 100
        )
          throw new DomainError("quota_exceeded", 409, "Не больше 100 активных расписаний на человека");
        const id = randomUUID(),
          v = input.payload;
        await c.query(
          "INSERT INTO recurrence_schedules(id,organization_id,project_id,owner_id,name,template_id,revision_id,intent,pattern,next_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
          [
            id,
            a.organizationId,
            projectId,
            a.id,
            v.name,
            v.templateId,
            v.payload.revisionId,
            JSON.stringify(v.payload),
            JSON.stringify(v.pattern),
            first.instant,
          ],
        );
        const s = (await scheduleRow(c, id))!;
        await audit(c, a, s, input.commandId, "recurrence.created");
        return card(s, a, true);
      },
    );
    await lockSession(c, a);
    return result;
  });
}
export async function listRecurrences(a: Actor, projectId: string, cursor?: string) {
  return transaction(async (c) => {
    const p = await requireActiveProject(a, projectId, "read", c);
    // Keyset scan bounded even when some source projects are no longer visible.
    const anchor = cursor ? await scheduleRow(c, cursor) : null;
    if (cursor && (!anchor || anchor.project_id !== projectId || anchor.organization_id !== a.organizationId))
      throw missing();
    const rows = (
      await c.query<ScheduleRow>(
        "SELECT * FROM recurrence_schedules WHERE project_id=$1 AND organization_id=$2 AND ($3::timestamptz IS NULL OR (created_at,id)<($3,$4::uuid)) ORDER BY created_at DESC,id DESC LIMIT 51",
        [projectId, a.organizationId, anchor?.created_at ?? null, anchor?.id ?? null],
      )
    ).rows;
    const schedules = [];
    for (const s of rows.slice(0, 50)) {
      try {
        await access(c, a, s);
        schedules.push(card(s, a, p.capabilities.includes("manage_structure")));
      } catch (e) {
        if (!(e instanceof DomainError && [403, 404].includes(e.status))) throw e;
      }
    }
    await lockSession(c, a);
    return RecurrenceListSchema.parse({ schedules, nextCursor: rows.length > 50 ? rows[49]!.id : null });
  });
}
export async function readRecurrence(a: Actor, id: string) {
  return transaction(async (c) => {
    const s = await scheduleRow(c, id);
    if (!s) throw missing();
    const p = await access(c, a, s);
    await lockSession(c, a);
    return card(s, a, p.capabilities.includes("manage_structure"));
  });
}
export async function commandRecurrence(a: Actor, id: string, input: RecurrenceCommand) {
  return transaction(async (c) => {
    const s = await scheduleRow(c, id, true);
    if (!s) throw missing();
    const p = await access(c, a, s),
      action = input.payload.action;
    if (
      s.owner_id !== a.id &&
      (!["pause", "archive"].includes(action) || !p.capabilities.includes("manage_structure"))
    )
      throw new DomainError("forbidden", 403, "Изменить расписание может только его автор");
    if (action === "configure")
      await validateIntent(c, a, s.project_id, input.payload.config, input.commandId);
    if (action === "resume") await validateIntent(c, a, s.project_id, scheduleConfig(s), input.commandId);
    const result = await idempotent(
      c,
      a,
      "recurrence.command",
      input.commandId,
      { id, input },
      RecurrenceSchema,
      async () => {
        assertVersion(s.version, input.expectedVersion);
        if (s.state === "archived") throw new DomainError("archived", 409, "Расписание архивировано");
        await c.query(
          "UPDATE recurrence_occurrences SET state='cancelled',capability_hash=NULL,lease_until=NULL WHERE schedule_id=$1 AND state='pending'",
          [id],
        );
        const config = action === "configure" ? input.payload.config : scheduleConfig(s);
        const now = (await c.query<{ now: Date }>("SELECT clock_timestamp() AS now")).rows[0]!.now;
        // Editing starts from now. Resume preserves the durable catch-up cursor; cancelled keys advance on sweep.
        const next =
          action === "configure"
            ? (previewRecurrence(config.pattern, now.toISOString(), 1)[0]?.instant ?? null)
            : (s.next_at?.toISOString() ?? null);
        const state =
          action === "pause"
            ? "paused"
            : action === "archive"
              ? "archived"
              : action === "configure" && s.state !== "active"
                ? "paused"
                : next
                  ? "active"
                  : "completed";
        await c.query(
          "UPDATE recurrence_schedules SET name=$2,template_id=$3,revision_id=$4,intent=$5,pattern=$6,next_at=$7,state=$8,reason=NULL,version=version+1 WHERE id=$1",
          [
            id,
            config.name,
            config.templateId,
            config.payload.revisionId,
            JSON.stringify(config.payload),
            JSON.stringify(config.pattern),
            next,
            state,
          ],
        );
        const row = (await scheduleRow(c, id))!;
        await audit(c, a, row, input.commandId, "recurrence." + action);
        return card(row, a, p.capabilities.includes("manage_structure"));
      },
    );
    await lockSession(c, a);
    return result;
  });
}
export async function recurrenceHistory(a: Actor, id: string) {
  return transaction(async (c) => {
    const s = await scheduleRow(c, id);
    if (!s) throw missing();
    await access(c, a, s);
    const rows = (
      await c.query<{ id: string; instant: Date; local_date: string; state: string; result: unknown }>(
        "SELECT id,instant,local_date::text AS local_date,state,result FROM recurrence_occurrences WHERE schedule_id=$1 ORDER BY instant DESC LIMIT 20",
        [id],
      )
    ).rows;
    const runs = [];
    for (const o of rows) {
      let result = null;
      if (o.result) {
        const parsed = WorkTemplateResultSchema.parse(o.result);
        try {
          await requireActiveProject(a, parsed.projectId, "read", c);
          result = parsed;
        } catch (e) {
          if (!(e instanceof DomainError && [403, 404].includes(e.status))) throw e;
        }
      }
      runs.push({ id: o.id, instant: o.instant.toISOString(), date: o.local_date, state: o.state, result });
    }
    await lockSession(c, a);
    return RecurrenceHistorySchema.parse({ runs });
  });
}
export async function executeRecurrence(id: string, token: string) {
  // The only input is an occurrence-scoped opaque lease, never actor, template or task fields.
  let claim: { scheduleId: string; occurrenceId: string; token: string; generation: number } | undefined;
  try {
    return await transaction(async (c) => {
      const hint = await occurrenceRow(c, id);
      const s = hint ? await scheduleRow(c, hint.schedule_id, true) : undefined,
        o = await occurrenceRow(c, id, true);
      await assertCapability(c, s, o, token);
      if (!s || !o) throw missing();
      claim = { scheduleId: s.id, occurrenceId: o.id, token, generation: o.generation };
      const a = await lockActor(c, {
        id: s.owner_id,
        organizationId: s.organization_id,
        expiresAt: o.lease_until!.getTime(),
        globalRole: "user",
        accountType: "internal",
      });
      await requireActiveProject(a, s.project_id, "create", c);
      // Replay is guarded by current owner/source/result permissions just like initial execution.
      await guardWorkTemplateReference(c, a, o.template_id, true);
      if (o.state === "completed") {
        const result = WorkTemplateResultSchema.parse(o.result);
        await requireActiveProject(a, result.projectId, "read", c);
        await assertCapability(c, s, o, token);
        await lockSession(c, a);
        return { status: "completed", result };
      }
      const pattern = RecurrencePatternSchema.parse(s.pattern),
        input = occurrenceApply(o, pattern);
      const result = await applyWorkTemplateWithin(c, a, o.template_id, input);
      await c.query(
        "UPDATE recurrence_occurrences SET state='completed',result=$2,completed_at=clock_timestamp() WHERE id=$1",
        [id, JSON.stringify(result)],
      );
      const next = nextRecurrence(pattern, o.instant.toISOString());
      await c.query(
        "UPDATE recurrence_schedules SET next_at=$2,state=CASE WHEN $2::timestamptz IS NULL THEN 'completed' ELSE 'active' END,reason=NULL WHERE id=$1",
        [s.id, next?.instant ?? null],
      );
      await audit(c, a, (await scheduleRow(c, s.id))!, o.id, "recurrence.executed");
      // The row locks prevent lease takeover/edit; a lease expiring during clone rolls back all entities.
      await assertCapability(c, s, o, token);
      await lockSession(c, a);
      return { status: "completed", result };
    });
  } catch (e) {
    if (claim && e instanceof z.ZodError) {
      await deferRecurrence(claim, "invalid_intent");
      return { status: "suspended" };
    }
    if (
      claim &&
      e instanceof DomainError &&
      e.code !== "invalid_capability" &&
      [400, 401, 403, 404, 409].includes(e.status)
    ) {
      await deferRecurrence(claim, [401, 403, 404].includes(e.status) ? "access_changed" : "invalid_intent");
      return { status: "suspended" };
    }
    throw e;
  }
}
