import { randomUUID } from "node:crypto";
import { transaction } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  TaskLifecycleResultSchema,
  TaskHistoryPageSchema,
  FieldDefinitionSchema,
  type TaskLifecycleCommand,
  type Language,
} from "@polka/contracts";
import { requireProject, people, journal } from "../../identity/index.js";
import { idempotent, assertVersion, emit } from "../../../commands.js";
import * as tasks from "../infrastructure/task.repository.js";
import * as fields from "../infrastructure/fields.repository.js";
import { views } from "./tasks.use-case.js";
import { historyChanges } from "../domain/history.js";
import { lockProjectTree, assertParent, assertCompletion } from "./subtasks.use-case.js";
const missing = () => new DomainError("not_found", 404, "Объект не найден");
const conflict = (s: string) => new DomainError("structure_conflict", 409, s);
const state = (row: { deleted: boolean; archived: boolean }) =>
  row.deleted ? ("deleted" as const) : row.archived ? ("archived" as const) : ("active" as const);
export async function listTaskRecovery(
  actor: Actor,
  projectId: string,
  wanted: "archived" | "deleted",
  cursor?: string,
) {
  return transaction(async (c) => {
    await requireProject(actor, projectId, "read", c);
    return views(
      c,
      actor,
      projectId,
      await tasks.listRecovery(c, actor.organizationId, projectId, wanted, cursor),
    );
  });
}
export async function taskHistory(actor: Actor, id: string, cursor?: string, language?: Language) {
  return transaction(async (c) => {
    const task = await tasks.findById(c, actor.organizationId, id, false, true);
    if (!task) throw missing();
    await requireProject(actor, task.project_id, "read", c);
    let at: string | null = null;
    if (cursor) {
      const r = await c.query<{ created_at: string }>(
        "SELECT created_at::text AS created_at FROM audit_events WHERE id=$1 AND organization_id=$2 AND aggregate_id=$3 AND scope_id=$4",
        [cursor, actor.organizationId, id, task.project_id],
      );
      if (!r.rows[0]) throw missing();
      at = r.rows[0].created_at;
    }
    const r = await c.query<{
      id: string;
      action: string;
      actor_id: string;
      created_at: Date;
      before_data: unknown;
      after_data: unknown;
    }>(
      `SELECT id,action,actor_id,created_at,before_data,after_data FROM audit_events WHERE organization_id=$1 AND aggregate_id=$2 AND scope_id=$3 AND ($4::timestamptz IS NULL OR (created_at,id)<($4::timestamptz,$5::uuid)) ORDER BY created_at DESC,id DESC LIMIT 51`,
      [actor.organizationId, id, task.project_id, at, cursor ?? null],
    );
    const visible = r.rows.slice(0, 50);
    const actors = await people(
      actor.organizationId,
      visible.map((r) => r.actor_id),
      c,
    );
    const definitions = (await fields.list(c, actor.organizationId, task.project_id)).map((f) =>
      FieldDefinitionSchema.parse({
        id: f.id,
        projectId: f.project_id,
        name: f.name,
        type: f.type,
        showOnCard: f.show_on_card,
        position: f.position,
        archived: f.archived,
        version: f.version,
        options: f.options,
      }),
    );
    return TaskHistoryPageSchema.parse({
      entries: visible.map((r) => ({
        id: r.id,
        action: r.action,
        actor:
          actors.get(r.actor_id) ??
          (language === "en" ? "Team member" : language === "zh-CN" ? "成员" : "Сотрудник"),
        at: r.created_at.toISOString(),
        changes: historyChanges(r.before_data, r.after_data, definitions, language),
      })),
      nextCursor: r.rows.length > 50 ? visible.at(-1)!.id : null,
    });
  });
}
export async function taskLifecycle(actor: Actor, id: string, input: TaskLifecycleCommand) {
  return transaction(async (c) => {
    const locator = await tasks.findById(c, actor.organizationId, id, false, true);
    if (!locator) throw missing();
    await lockProjectTree(c, locator.project_id);
    const row = await tasks.findById(c, actor.organizationId, id, true, true);
    if (!row) throw missing();
    await requireProject(actor, row.project_id, ["edit_fields", "manage_structure"], c);
    if (row.board_archived) throw conflict("Сначала восстановите доску");
    return idempotent(
      c,
      actor,
      "task.lifecycle",
      input.commandId,
      { id, ...input },
      TaskLifecycleResultSchema,
      async () => {
        assertVersion(row.version, input.expectedVersion);
        const action = input.payload.action;
        if (action === "archive" && (row.archived || row.deleted))
          throw conflict("Задача уже в архиве или корзине");
        if (action === "trash" && row.deleted) throw conflict("Задача уже в корзине");
        if (action === "restore" && !row.archived && !row.deleted) throw conflict("Задача уже в работе");
        const tree = await c.query<{ id: string }>(
          `WITH RECURSIVE d(id) AS (SELECT $1::uuid UNION SELECT t.id FROM tasks t JOIN d ON t.parent_id=d.id WHERE t.organization_id=$2 AND t.project_id=$3) SELECT id FROM d LIMIT 1001`,
          [id, actor.organizationId, row.project_id],
        );
        if (tree.rows.length > 1000) throw conflict("Разделите поддерево: не больше 1000 задач за операцию");
        const candidates = await c.query<{
          id: string;
          version: number;
          archived: boolean;
          deleted: boolean;
          archive_group: string | null;
          delete_group: string | null;
        }>(
          "SELECT id,version,archived_at IS NOT NULL AS archived,deleted_at IS NOT NULL AS deleted,archive_group,delete_group FROM tasks WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",
          [tree.rows.map((x) => x.id)],
        );
        const archivedBoards = await c.query(
          "SELECT 1 FROM tasks t JOIN project_boards b ON b.id=t.board_id WHERE t.id=ANY($1::uuid[]) AND b.archived_at IS NOT NULL LIMIT 1",
          [tree.rows.map((x) => x.id)],
        );
        if (archivedBoards.rows.length) throw conflict("Сначала восстановите доски подзадач");
        const group = randomUUID();
        const changed = candidates.rows.filter((x) =>
          action === "archive"
            ? !x.archived && !x.deleted
            : action === "trash"
              ? !x.deleted
              : row.deleted
                ? x.delete_group === row.delete_group
                : !x.deleted && x.archive_group === row.archive_group,
        );
        if (action === "restore") {
          const parent = row.parent_id
            ? await tasks.findById(c, actor.organizationId, row.parent_id, false, true)
            : null;
          if (parent && (parent.archived || parent.deleted)) throw conflict("Сначала восстановите родителя");
        }
        for (const x of changed) {
          const change =
            action === "archive"
              ? "archived_at=now(),archive_group=$2"
              : action === "trash"
                ? "deleted_at=now(),delete_group=$2"
                : row.deleted
                  ? "deleted_at=NULL,delete_group=NULL"
                  : "archived_at=NULL,archive_group=NULL";
          await c.query(
            `UPDATE tasks SET ${change},version=version+1,updated_at=now() WHERE id=$1`,
            action === "archive" || action === "trash" ? [x.id, group] : [x.id],
          );
        }
        // Revalidate workflow after the entire restore; any failure rolls the entire group back.
        if (action === "restore")
          for (const x of changed) {
            const restored = await tasks.findById(c, actor.organizationId, x.id, false, true);
            if (restored && !restored.archived && !restored.deleted) {
              await assertParent(
                c,
                actor.organizationId,
                row.project_id,
                restored.id,
                restored.parent_id,
                restored.status,
              );
              await assertCompletion(c, restored.id, restored.status, restored.completion_policy);
            }
          }
        for (const x of changed) {
          const updated = await tasks.findById(c, actor.organizationId, x.id, false, true);
          if (!updated) throw missing();
          const event =
            "task." + (action === "archive" ? "archived" : action === "trash" ? "deleted" : "restored");
          await c.query(
            "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
            [
              randomUUID(),
              actor.organizationId,
              row.project_id,
              actor.id,
              event,
              x.id,
              JSON.stringify({ state: state(x) }),
              JSON.stringify({ state: state(updated), version: updated.version }),
            ],
          );
          await journal(c, {
            organizationId: actor.organizationId,
            actor,
            action: "task.updated",
            objectType: "task",
            objectId: x.id,
            correlationId: input.commandId,
          });
          await emit(
            c,
            actor,
            {
              eventType: "task.updated",
              aggregateId: x.id,
              aggregateVersion: updated.version,
              scopeId: row.project_id,
              payload: { taskId: x.id },
            },
            input.commandId,
          );
        }
        const after = await tasks.findById(c, actor.organizationId, id, false, true);
        return { taskId: id, version: after!.version, state: state(after!), affected: changed.length };
      },
    );
  });
}
