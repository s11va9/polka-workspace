import { notificationSourcesSQL } from "@polka/task-source";
import { randomUUID } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  TaskLinksSchema,
  LinkResultSchema,
  type LinkCommand,
  type LinkedTarget,
  type TaskCard,
} from "@polka/contracts";
import { requireProject, requireActiveProject, readableProjects, journal } from "../../identity/index.js";
import { pageReference } from "../../documents/index.js";
import { assertVersion, emit, idempotent } from "../../../commands.js";
import { lockProjectTree } from "./subtasks.use-case.js";
import { assertTaskWritable } from "../domain/task.js";
import * as tasks from "../infrastructure/task.repository.js";
import * as repo from "../infrastructure/links.repository.js";
const notFound = () => new DomainError("not_found", 404, "Объект не найден");
const conflict = (s: string) => new DomainError("structure_conflict", 409, s);
export async function taskReference(
  c: PoolClient,
  actor: Actor,
  id: string,
  includeStatus = false,
): Promise<(LinkedTarget & { status?: TaskCard["status"] }) | null> {
  const row = await tasks.findById(c, actor.organizationId, id);
  if (!row || row.archived || row.deleted || row.board_archived) return null;
  try {
    await requireActiveProject(actor, row.project_id, "read", c);
  } catch (e) {
    if (e instanceof DomainError && [403, 404].includes(e.status)) return null;
    throw e;
  }
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    key: row.key,
    type: "task",
    ...(includeStatus ? { status: row.status } : {}),
  };
}
export async function getTaskLinks(actor: Actor, id: string, includeStatus = false) {
  return transaction(async (c) => {
    await c.query("SELECT id FROM tasks WHERE id=$1 AND organization_id=$2 FOR SHARE", [
      id,
      actor.organizationId,
    ]);
    const row = await tasks.findById(c, actor.organizationId, id);
    if (!row) throw notFound();
    await requireProject(actor, row.project_id, "read", c);
    const rows = await repo.links(c, actor.organizationId, id);
    const links = [];
    for (const l of rows) {
      const outgoing = l.source_id === id;
      const target =
        l.kind === "page"
          ? l.target_page_id
            ? await pageReference(actor, l.target_page_id, c)
            : null
          : await taskReference(
              c,
              actor,
              outgoing ? (l.target_task_id ?? "00000000-0000-0000-0000-000000000000") : l.source_id,
              includeStatus,
            );
      links.push({
        id: l.id,
        kind: l.kind,
        direction: outgoing ? ("outgoing" as const) : ("incoming" as const),
        target,
      });
    }
    return TaskLinksSchema.parse({ taskId: id, version: row.version, links });
  });
}
export async function editTaskLinks(actor: Actor, id: string, input: LinkCommand) {
  return transaction((c) => editTaskLinksWithin(c, actor, id, input));
}
// Caller owns commit/rollback and final session guard. Same canonical command as REST.
export async function editTaskLinksWithin(c: PoolClient, actor: Actor, id: string, input: LinkCommand) {
  const locator = await tasks.findById(c, actor.organizationId, id);
  if (!locator) throw notFound();
  await lockProjectTree(c, locator.project_id);
  // Project → organization graph → task; board revision cannot invert placement locks.
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    "polka:task-links:" + actor.organizationId,
  ]);
  const row = await tasks.findById(c, actor.organizationId, id, true);
  if (!row) throw notFound();
  await requireProject(actor, row.project_id, "edit_fields", c);
  assertTaskWritable(row);
  return idempotent(c, actor, "task.links", input.commandId, { id, ...input }, LinkResultSchema, async () => {
    assertVersion(row.version, input.expectedVersion);
    const p = input.payload;
    let linkId: string;
    let target: LinkedTarget | null = null;
    if (p.action === "add") {
      if (p.kind !== "page" && p.targetId === id) throw conflict("Задачу нельзя связать с собой");
      target =
        p.kind === "page"
          ? await pageReference(actor, p.targetId, c)
          : await taskReference(c, actor, p.targetId);
      if (!target) throw notFound();
      const existing = await repo.links(c, actor.organizationId, id);
      if (existing.filter((l) => l.source_id === id).length >= 100)
        throw conflict("Не больше 100 исходящих связей");
      if (
        existing.some(
          (l) =>
            l.kind === p.kind &&
            (l.target_task_id === p.targetId ||
              l.target_page_id === p.targetId ||
              (p.kind === "related" && l.source_id === p.targetId)),
        )
      )
        throw conflict("Эта связь уже существует");
      if (p.kind !== "page") {
        const incoming = await c.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM task_links WHERE target_task_id=$1",
          [p.targetId],
        );
        if (incoming.rows[0]!.n >= 100) throw conflict("Не больше 100 входящих связей");
      }
      if (p.kind === "blocks" && (await repo.reaches(c, actor.organizationId, p.targetId, id)))
        throw conflict("Зависимости образуют цикл");
      linkId = randomUUID();
      await c.query(
        "INSERT INTO task_links(id,organization_id,source_id,kind,target_task_id,target_page_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [
          linkId,
          actor.organizationId,
          id,
          p.kind,
          p.kind === "page" ? null : p.targetId,
          p.kind === "page" ? p.targetId : null,
          actor.id,
        ],
      );
    } else {
      const l = (await repo.links(c, actor.organizationId, id)).find(
        (l) => l.id === p.linkId && l.source_id === id,
      );
      if (!l) throw notFound();
      linkId = l.id;
      if (l.target_task_id) target = await taskReference(c, actor, l.target_task_id);
      await c.query("DELETE FROM task_links WHERE id=$1", [linkId]);
    }
    const after = await tasks.update(c, row, {});
    await c.query(
      "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        randomUUID(),
        actor.organizationId,
        row.project_id,
        actor.id,
        "task.link_" + (p.action === "add" ? "added" : "removed"),
        id,
        null,
        JSON.stringify({ linkId, kind: p.action === "add" ? p.kind : undefined, version: after.version }),
      ],
    );
    await journal(c, {
      organizationId: actor.organizationId,
      actor,
      action: "task.updated",
      objectType: "task",
      objectId: id,
      correlationId: input.commandId,
    });
    for (const [taskId, projectId, version] of [
      [id, row.project_id, after.version],
      ...(target?.type === "task"
        ? [
            [
              target.id,
              target.projectId!,
              (await tasks.findById(c, actor.organizationId, target.id))!.version,
            ],
          ]
        : []),
    ] as [string, string, number][])
      await emit(
        c,
        actor,
        {
          eventType: "task.updated",
          aggregateId: taskId,
          aggregateVersion: version,
          scopeId: projectId,
          payload: { taskId },
        },
        input.commandId,
      );
    return { taskId: id, version: after.version };
  });
}

// Public backlink source port; documents do not query task link repositories directly.
export async function taskPageBacklinks(c: PoolClient, actor: Actor, pageId: string, includeStatus = false) {
  const projectIds = [...(await readableProjects(actor, c)).keys()];
  return (
    await c.query<{
      id: string;
      title: string;
      key: string;
      type: "task";
      status?: "todo" | "doing" | "done";
    }>(
      `WITH sources AS (${notificationSourcesSQL}) SELECT s.id,s.title,s.key,${includeStatus ? "s.status," : ""}'task'::text AS type FROM task_links l JOIN sources s ON s.id=l.source_id WHERE l.target_page_id=$1 AND s.organization_id=$2 AND s.project_id=ANY($3::uuid[]) ORDER BY s.title,s.id LIMIT 100`,
      [pageId, actor.organizationId, projectIds],
    )
  ).rows;
}
