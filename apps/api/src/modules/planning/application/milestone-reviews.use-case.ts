import { randomUUID } from "node:crypto";
import { transaction } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { lockSession, journal, people } from "@polka/identity-port";
import {
  MilestoneReviewEntrySchema,
  MilestoneReviewsPageSchema,
  type SubmitMilestoneReview,
} from "@polka/contracts";
import { assertVersion, emit, idempotent } from "../../../commands.js";
import { taskAccess } from "../../tasks/index.js";

const columns = `version,decision,criterion,actual,evidence_url AS "evidenceUrl",author_id AS "authorId",author_name AS "authorName",to_char(decided_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "decidedAt"`;
export async function milestoneReviews(actor: Actor, taskId: string, before?: number) {
  return transaction(async (c) => {
    await taskAccess(c, actor, taskId, "read");
    const result = await c.query(
      `SELECT ${columns} FROM task_milestone_reviews WHERE task_id=$1 AND ($2::int IS NULL OR version < $2) ORDER BY version DESC LIMIT 21`,
      [taskId, before ?? null],
    );
    const entries = result.rows.slice(0, 20);
    await lockSession(c, actor);
    return MilestoneReviewsPageSchema.parse({
      entries,
      nextBefore: result.rows.length > 20 ? entries.at(-1)!.version : null,
    });
  });
}
export async function submitMilestoneReview(actor: Actor, taskId: string, input: SubmitMilestoneReview) {
  return transaction(async (c) => {
    const source = await taskAccess(c, actor, taskId, "edit_fields");
    if (source.role !== "manager")
      throw new DomainError("forbidden", 403, "Решение о приёмке фиксирует руководитель проекта");
    if (!source.milestone)
      throw new DomainError("invalid_milestone", 400, "Приёмка доступна только для вехи");
    const result = await idempotent(
      c,
      actor,
      "planning.milestone.review",
      input.commandId,
      { taskId, ...input },
      MilestoneReviewEntrySchema,
      async () => {
        const previous = await c.query<{ version: number }>(
          `SELECT version FROM task_milestone_reviews WHERE task_id=$1 ORDER BY version DESC LIMIT 1`,
          [taskId],
        );
        const currentVersion = previous.rows[0]?.version ?? 0;
        assertVersion(currentVersion, input.expectedVersion);
        const name = (await people(actor.organizationId, [actor.id], c)).get(actor.id) ?? "Пользователь";
        const { decision, criterion, actual, evidenceUrl } = input.payload;
        const row = await c.query(
          `INSERT INTO task_milestone_reviews(task_id,organization_id,project_id,version,decision,criterion,actual,evidence_url,author_id,author_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${columns}`,
          [
            taskId,
            actor.organizationId,
            source.projectId,
            currentVersion + 1,
            decision,
            criterion,
            actual,
            evidenceUrl,
            actor.id,
            name,
          ],
        );
        const entry = MilestoneReviewEntrySchema.parse(row.rows[0]);
        const action = "task.milestone.reviewed";
        await c.query(
          "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
          [
            randomUUID(),
            actor.organizationId,
            source.projectId,
            actor.id,
            action,
            taskId,
            JSON.stringify({ version: currentVersion }),
            JSON.stringify({ version: entry.version, decision }),
          ],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action,
          objectType: "task",
          objectId: taskId,
          correlationId: input.commandId,
        });
        await emit(
          c,
          actor,
          {
            eventType: action,
            aggregateId: taskId,
            aggregateVersion: entry.version,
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
