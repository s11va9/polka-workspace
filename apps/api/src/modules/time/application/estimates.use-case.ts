import { randomUUID } from "node:crypto";
import { transaction } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { lockSession, journal, people } from "@polka/identity-port";
import { EstimateSchema, TimeReportSchema, type SetEstimate, type TimeReportQuery } from "@polka/contracts";
import { taskAccess, readableTaskSources } from "../../tasks/index.js";
import { idempotent, assertVersion, emit } from "../../../commands.js";
import * as repo from "../infrastructure/estimates.repository.js";
import { MAX_REPORT_ROWS } from "../domain/estimates.js";
export async function readEstimate(actor: Actor, taskId: string) {
  return transaction(async (c) => {
    await taskAccess(c, actor, taskId, "read");
    const r = EstimateSchema.parse(await repo.estimate(c, taskId));
    await lockSession(c, actor);
    return r;
  });
}
export async function setEstimate(actor: Actor, taskId: string, input: SetEstimate) {
  return transaction(async (c) => {
    const source = await taskAccess(c, actor, taskId, "edit_fields");
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["polka:estimate:" + taskId]);
    const result = await idempotent(
      c,
      actor,
      "time.estimate",
      input.commandId,
      { taskId, ...input },
      EstimateSchema,
      async () => {
        const before = await repo.estimate(c, taskId);
        assertVersion(before.version, input.expectedVersion);
        await c.query(
          `INSERT INTO task_estimates(task_id,organization_id,project_id,estimate_seconds) VALUES($1,$2,$3,$4)
 ON CONFLICT(task_id) DO UPDATE SET estimate_seconds=excluded.estimate_seconds,version=task_estimates.version+1,updated_at=now()`,
          [taskId, actor.organizationId, source.projectId, input.payload.estimateSeconds],
        );
        const after = await repo.estimate(c, taskId);
        await c.query(
          "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,'time.estimate.changed',$5,$6,$7)",
          [
            randomUUID(),
            actor.organizationId,
            source.projectId,
            actor.id,
            taskId,
            JSON.stringify(before),
            JSON.stringify(after),
          ],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "time.estimate.changed",
          objectType: "estimate",
          objectId: taskId,
          correlationId: input.commandId,
        });
        await emit(
          c,
          actor,
          {
            eventType: "time.estimate.changed",
            aggregateId: taskId,
            aggregateVersion: after.version,
            scopeId: source.projectId,
            payload: { taskId },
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
export async function timeReport(actor: Actor, projectId: string, input: TimeReportQuery) {
  return transaction(async (c) => {
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const sources = await readableTaskSources(c, actor, projectId);
    if (!(await c.query("SELECT 1 FROM pg_timezone_names WHERE name=$1 LIMIT 1", [input.timezone])).rowCount)
      throw new DomainError("invalid_timezone", 400, "Неизвестный часовой пояс");
    const r = await repo.report(c, sources, [
      actor.organizationId,
      projectId,
      input.fromDate,
      input.toDate,
      input.timezone,
      input.authorId ?? null,
      input.rows ?? "all",
      MAX_REPORT_ROWS,
      ((input.pages?.tasks ?? 1) - 1) * MAX_REPORT_ROWS,
      ((input.pages?.authors ?? 1) - 1) * MAX_REPORT_ROWS,
      ((input.pages?.entries ?? 1) - 1) * MAX_REPORT_ROWS,
    ]);
    const choices = r.authorChoices as string[];
    const authors = r.authors as { id: string; actualSeconds: string }[],
      entries = r.entries as { authorId: string }[];
    const names = await people(
      actor.organizationId,
      [...new Set([...choices, ...authors.map((a) => a.id), ...entries.map((e) => e.authorId)])],
      c,
    );
    return TimeReportSchema.parse({
      ...r,
      query: input,
      authorChoices: choices
        .map((id) => ({ id, name: names.get(id) ?? "Пользователь" }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru")),
      authors: authors.map((a) => ({ ...a, name: names.get(a.id) ?? "Пользователь" })),
      entries: entries.map((e) => ({ ...e, authorName: names.get(e.authorId) ?? "Пользователь" })),
      truncated:
        Number(r.taskCount) > MAX_REPORT_ROWS ||
        Number(r.authorCount) > MAX_REPORT_ROWS ||
        Number(r.entryCount) > MAX_REPORT_ROWS,
    });
  });
}
