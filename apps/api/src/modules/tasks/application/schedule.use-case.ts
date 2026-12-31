import type { PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { filteredTaskScope } from "./query.use-case.js";
import { from, peopleOf } from "../infrastructure/task.repository.js";
import { persons } from "./people.js";
import { Id, ScheduleEdgeSchema, ScheduleOverviewSchema, type ScheduleOverviewQuery } from "@polka/contracts";
import { requireProject, readableProjects } from "../../identity/index.js";
import { scheduleLinks, type ScheduleRow } from "../infrastructure/links.repository.js";
export async function taskScheduleLinksWithin(c: PoolClient, actor: Actor, projectId: string, ids: string[]) {
  await requireProject(actor, projectId, "read", c);
  Id.parse(projectId);
  if (ids.length > 100 || new Set(ids).size !== ids.length)
    throw new DomainError("invalid_query", 400, "Не больше100 уникальных задач");
  for (const id of ids) Id.parse(id);
  if (!ids.length) return { edges: [], truncated: false };
  const visible = await readableProjects(actor, c);
  const rows = await scheduleLinks(c, actor.organizationId, projectId, ids);
  const endpoint = (row: ScheduleRow["source"] | null) => {
    if (!row || !row.active || !visible.has(row.projectId)) return null;
    const { projectId: _scope, active: _active, ...value } = row;
    return value;
  };
  return {
    truncated: rows.length > 1000,
    edges: rows.slice(0, 1000).map((r) =>
      ScheduleEdgeSchema.parse({
        id: r.id,
        from: endpoint(r.source),
        to: endpoint(r.target),
      }),
    ),
  };
}

export async function scheduleOverviewWithin(
  c: PoolClient,
  actor: Actor,
  projectId: string,
  input: ScheduleOverviewQuery,
) {
  const { where, values, bind } = await filteredTaskScope(c, actor, projectId, { spec: input.spec });
  const dates = await c.query<{ first: string | null; last: string | null }>(
    `SELECT min(coalesce(t.start_date,t.due_date))::text AS first,max(t.due_date)::text AS last ${from} WHERE ${where} AND t.due_date IS NOT NULL`,
    values,
  );
  const scope = [where, "t.due_date IS NOT NULL"];
  if (input.week) {
    const week = bind(input.week);
    scope.push(`t.due_date>=${week}::date AND coalesce(t.start_date,t.due_date)<${week}::date + 7`);
  } else scope.push("t.milestone");
  if (input.after) scope.push(`t.id>${bind(input.after)}::uuid`);
  const result = await c.query<{
    id: string;
    key: string;
    title: string;
    boardId: string;
    start: string;
    end: string;
    milestone: boolean;
  }>(
    `SELECT t.id,s.prefix||'-'||t.number AS key,t.title,t.board_id AS "boardId",
        coalesce(t.start_date,t.due_date)::text AS start,t.due_date::text AS end,t.milestone
      ${from} WHERE ${scope.join(" AND ")} ORDER BY t.id LIMIT 251`,
    values,
  );
  const rows = result.rows.slice(0, 250);
  const assignments = input.week
    ? await peopleOf(
        c,
        "task_assignees",
        rows.map((r) => r.id),
      )
    : new Map<string, string[]>();
  const person = await persons(c, actor, projectId, [...assignments.values()].flat());
  const items = rows.map((row) => ({
    ...row,
    assignees: (assignments.get(row.id) ?? []).map((id) => ({ id, name: person(id).name })),
  }));
  return ScheduleOverviewSchema.parse({
    ...dates.rows[0],
    items,
    next: result.rows.length > 250 ? rows.at(-1)!.id : null,
  });
}
