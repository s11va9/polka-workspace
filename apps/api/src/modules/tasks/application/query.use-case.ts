import { numberTotals } from "./sticker-summaries.js";
import { createHash } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  z,
  Id,
  TaskQueryPageSchema,
  BulkTasksResultSchema,
  type QueryRequest,
  type BulkTasks,
} from "@polka/contracts";
import { requireProject, readableProjects } from "../../identity/index.js";
import { columns, from, type TaskRow } from "../infrastructure/task.repository.js";
import * as fields from "../infrastructure/fields.repository.js";
import { validateQuery, compileQuery, querySort } from "../domain/query.js";
import { views, getTask, updateTask } from "./tasks.use-case.js";
import { estimatesForTasks } from "../../time/index.js";
import { fieldViews } from "./fields.use-case.js";
const digest = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const Cursor = z.strictObject({
  id: Id,
  value: z.string().max(1000).nullable(),
  fingerprint: z.string().length(64),
});
type DateWindow = { from: string; to: string; display?: "deadlines" | "bounds" | "span" };
export async function queryTasks(actor: Actor, projectId: string, input: QueryRequest, window?: DateWindow) {
  return queryScopes(actor, projectId, input, false, window);
}
export async function queryMyTasks(actor: Actor, input: QueryRequest, includeColumns = false) {
  return queryScopes(actor, null, input, includeColumns);
}
async function queryScopes(
  actor: Actor,
  projectId: string | null,
  input: QueryRequest,
  includeColumns = false,
  window?: DateWindow,
) {
  return transaction(async (c) => {
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const page = await queryTasksWithin(c, actor, projectId, input, window);
    if (!includeColumns) return page;
    const ids = [...new Set(page.tasks.flatMap((task) => (task.columnId ? [task.columnId] : [])))];
    const columnNames: Record<string, string> = {};
    if (ids.length) {
      const result = await c.query<{ id: string; name: string }>(
        "SELECT id, name FROM board_columns WHERE id = ANY($1::uuid[])",
        [ids],
      );
      for (const column of result.rows) columnNames[column.id] = column.name;
    }
    return { ...page, columnNames };
  });
}
// Public same-transaction read port; caller establishes the desired MVCC isolation before SQL.
export async function queryTasksWithin(
  c: PoolClient,
  actor: Actor,
  projectId: string | null,
  input: QueryRequest,
  window?: DateWindow,
) {
  const { projectIds, definitions, revision, values, bind, where } = await filteredTaskScope(
    c,
    actor,
    projectId,
    input,
    window,
  );
  const fingerprintFor = (columnId?: string) =>
    digest([
      actor.id,
      actor.organizationId,
      projectIds,
      input.boardId ?? null,
      columnId ?? null,
      input.spec,
      revision,
      ...(window ? [window] : []),
    ]);
  const fingerprint = fingerprintFor(input.columnId);
  const grouped = input.groupByColumn && input.boardId && !input.columnId && !input.cursor;
  let cursor: z.infer<typeof Cursor> | undefined;
  if (input.cursor) {
    try {
      cursor = Cursor.parse(JSON.parse(Buffer.from(input.cursor, "base64url").toString("utf8")));
    } catch {
      throw new DomainError("invalid_cursor", 400, "Некорректный курсор");
    }
    if (cursor.fingerprint !== fingerprint)
      throw new DomainError("conflict", 409, "Список изменился. Обновите его, чтобы продолжить.");
  }
  const count = await c.query<{
    column_id: string | null;
    total: number;
    checklist_done: number;
    checklist_total: number;
  }>(
    `SELECT ${grouped ? "t.column_id" : "NULL::uuid AS column_id"}, count(*)::int AS total,COALESCE(sum(i.done),0)::int AS checklist_done,COALESCE(sum(i.total),0)::int AS checklist_total ${from} LEFT JOIN LATERAL(SELECT count(*)::int AS total,count(*) FILTER(WHERE done)::int AS done FROM task_checklist_items WHERE task_id=t.id)i ON true WHERE ${where}
     ${grouped ? "GROUP BY GROUPING SETS ((t.column_id), ())" : ""}`,
    values,
  );
  const totals = input.boardId ? await numberTotals(c, where, values) : [];
  const summary = count.rows.find((row) => row.column_id === null)!;
  const order = input.spec.sort;
  const sort =
      order.field === "customNumber"
        ? `(SELECT (v.value#>>'{}')::numeric FROM task_field_values v WHERE v.task_id=t.id AND v.field_id=${bind(order.fieldId)}::uuid AND jsonb_typeof(v.value)='number')`
        : querySort[order.field],
    op = input.spec.sort.direction === "asc" ? ">" : "<";
  const numeric = ["rank", "createdAt", "updatedAt", "customNumber"].includes(input.spec.sort.field),
    cast = numeric ? "::numeric" : "::text";
  if (
    cursor?.value !== null &&
    cursor?.value !== undefined &&
    numeric &&
    !/^-?[0-9]+(\.[0-9]+)?$/.test(cursor.value)
  )
    throw new DomainError("invalid_cursor", 400, "Некорректный курсор");
  const after = cursor
    ? cursor.value === null
      ? `AND (${sort}) IS NULL AND t.id>${bind(cursor.id)}::uuid`
      : `AND ((${sort}) IS NULL OR (${sort})${op}${bind(cursor.value)}${cast} OR ((${sort})=${bind(cursor.value)}${cast} AND t.id>${bind(cursor.id)}::uuid))`
    : "";
  const limit = input.limit ?? 50;
  const result = await c.query<TaskRow & { sort_value: string | null }>(
    `SELECT ${columns(false)},(${sort})::text AS sort_value ${from} WHERE ${where} ${after} ORDER BY (${sort}) ${input.spec.sort.direction} NULLS LAST,t.id ASC LIMIT ${bind(limit + 1)}`,
    values,
  );
  const more = result.rows.length > limit,
    rows = result.rows.slice(0, limit),
    last = rows.at(-1);
  const tasks = [],
    allFields = new Map<string, import("@polka/contracts").TaskFieldValue[]>();
  const visible = new Set(definitions.filter((field) => !field.archived).map((field) => field.id));
  const stickers = new Set(
    definitions.filter((field) => field.show_on_card && !field.archived).map((field) => field.id),
  );
  for (const pid of new Set(rows.map((r) => r.project_id))) {
    const group = rows.filter((r) => r.project_id === pid);
    const displayed = new Map<string, import("@polka/contracts").TaskFieldValue[]>();
    for (const [id, values] of await fieldViews(
      c,
      actor,
      pid,
      group.map((r) => r.id),
      false,
    )) {
      allFields.set(
        id,
        values.filter((value) => visible.has(value.fieldId)),
      );
      displayed.set(
        id,
        values.filter((value) => stickers.has(value.fieldId)),
      );
    }
    tasks.push(...(await views(c, actor, pid, group, displayed)));
  }
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const estimates =
    input.includeEstimates && rows.length
      ? await estimatesForTasks(
          c,
          actor.organizationId,
          rows.map((r) => r.id),
        )
      : null;
  const cursorFor = (row: typeof last, scope: string) =>
    row
      ? Buffer.from(JSON.stringify({ id: row.id, value: row.sort_value, fingerprint: scope })).toString(
          "base64url",
        )
      : null;
  const columnStats = grouped
    ? count.rows.flatMap((column) => {
        if (!column.column_id) return [];
        const included = rows.filter((row) => row.column_id === column.column_id);
        return [
          {
            columnId: column.column_id,
            total: column.total,
            checklistDone: column.checklist_done,
            checklistTotal: column.checklist_total,
            nextCursor:
              included.length < column.total
                ? cursorFor(included.at(-1), fingerprintFor(column.column_id))
                : null,
          },
        ];
      })
    : undefined;
  return TaskQueryPageSchema.parse({
    ...(columnStats ? { columnStats } : {}),
    tasks: rows.map((row) => {
      const t = byId.get(row.id)!;
      return {
        ...t,
        ...(input.includeEstimates ? { estimateSeconds: estimates?.get(t.id) ?? null } : {}),
        fields: allFields.get(t.id) ?? [],
      };
    }),
    total: summary.total,
    checklistDone: summary.checklist_done,
    checklistTotal: summary.checklist_total,
    numberTotals: totals,
    revision,
    nextCursor: more ? cursorFor(last, fingerprint) : null,
  });
}
export async function filteredTaskScope(
  c: PoolClient,
  actor: Actor,
  projectId: string | null,
  input: QueryRequest,
  window?: DateWindow,
) {
  validateQuery(input.spec);
  if (projectId) await requireProject(actor, projectId, "read", c);
  const projectIds = projectId ? [projectId] : [...(await readableProjects(actor, c)).keys()].sort();
  const boards = await c.query<{ id: string; version: number; archived: boolean }>(
    "SELECT id,version,archived_at IS NOT NULL AS archived FROM project_boards WHERE project_id=ANY($1::uuid[]) ORDER BY id",
    [projectIds],
  );
  if (input.boardId && !boards.rows.some((b) => b.id === input.boardId && !b.archived))
    throw new DomainError("not_found", 404, "Доска не найдена");
  const definitions = await fields.listScopes(c, actor.organizationId, projectIds);
  const order = input.spec.sort;
  if (
    order.field === "customNumber" &&
    !definitions.some((d) => d.id === order.fieldId && d.type === "number" && !d.archived)
  ) {
    throw new DomainError("invalid_query", 400, "Числовое поле недоступно");
  }
  const predicates = [...input.spec.all, ...input.spec.any];
  const current = predicates.filter((p) => p.kind === "sprint");
  for (const p of predicates) {
    if (
      (p.kind === "custom" || p.kind === "sprint") &&
      !definitions.some(
        (d) => d.id === p.fieldId && !d.archived && (p.kind !== "sprint" || d.type === "sprint"),
      )
    )
      throw new DomainError("invalid_query", 400, "Поле недоступно");
  }
  const zones = [...new Set(current.map((p) => p.timeZone))];
  const days = zones.length
    ? (
        await c.query<{ name: string; day: string }>(
          "SELECT name,to_char(CURRENT_TIMESTAMP AT TIME ZONE name,'YYYY-MM-DD') AS day FROM pg_timezone_names WHERE name=ANY($1::text[]) ORDER BY name",
          [zones],
        )
      ).rows
    : [];
  const resolved = new Map<string, string[]>();
  for (const p of current) {
    const day = days.find((d) => d.name === p.timeZone)?.day;
    if (!day) throw new DomainError("invalid_query", 400, "Некорректный часовой пояс");
    const field = definitions.find((d) => d.id === p.fieldId)!;
    resolved.set(
      p.fieldId + ":" + p.timeZone,
      field.options
        .filter((o) => !o.archived && o.startDate && o.endDate && o.startDate <= day && o.endDate >= day)
        .map((o) => o.id),
    );
  }
  const revision = digest([
    input.boardId ? boards.rows.filter((board) => board.id === input.boardId) : boards.rows,
    definitions.map((d) => [d.id, d.version, d.archived]),
    days,
    [...resolved],
  ]);
  const values: unknown[] = [actor.organizationId, projectIds];
  const bind = (v: unknown) => {
    values.push(v);
    return "$" + values.length;
  };
  const base = [
    `t.organization_id=$1 AND t.project_id=ANY($2::uuid[]) AND t.archived_at IS NULL AND t.deleted_at IS NULL AND EXISTS(SELECT 1 FROM project_boards b WHERE b.id=t.board_id AND b.archived_at IS NULL)`,
  ];
  if (!projectId)
    base.push("EXISTS(SELECT 1 FROM projects p WHERE p.id=t.project_id AND p.archived_at IS NULL)");
  if (input.boardId) base.push(`t.board_id=${bind(input.boardId)}::uuid`);
  if (input.columnId) {
    const col = await c.query(
      "SELECT id FROM board_columns WHERE id=$1 AND project_id=ANY($2::uuid[]) AND archived_at IS NULL AND ($3::uuid IS NULL OR board_id=$3)",
      [input.columnId, projectIds, input.boardId ?? null],
    );
    if (!col.rowCount) throw new DomainError("not_found", 404, "Колонка не найдена");
    base.push(`t.column_id=${bind(input.columnId)}::uuid`);
  }
  base.push(compileQuery(input.spec, values, resolved));
  if (window) {
    // Apply the window before counting and paging, independently of the user's all/any filters.
    const start = bind(window.from) + "::date",
      end = bind(window.to) + "::date";
    const due = `t.due_date BETWEEN ${start} AND ${end}`;
    if (window.display === "deadlines") base.push(due);
    else if (window.display === "bounds") base.push(`(${due} OR t.start_date BETWEEN ${start} AND ${end})`);
    else base.push(`t.due_date >= ${start} AND COALESCE(t.start_date,t.due_date) <= ${end}`);
  }
  return { projectIds, definitions, revision, values, bind, where: base.join(" AND ") };
}
export async function bulkTasks(actor: Actor, projectId: string, input: BulkTasks) {
  await requireProject(actor, projectId, "read");
  const results = [];
  // Each row is a canonical command/transaction. A failed row cannot roll back another success.
  for (const row of input.rows) {
    try {
      const task = await getTask(actor, row.taskId);
      if (task.projectId !== projectId) throw new DomainError("not_found", 404, "Объект не найден");
      const updated = await updateTask(actor, row.taskId, {
        commandId: row.commandId,
        expectedVersion: row.expectedVersion,
        payload: input.payload,
      });
      results.push({ taskId: row.taskId, ok: true, version: updated.version });
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      results.push({ taskId: row.taskId, ok: false, code: e.code, message: e.message });
    }
  }
  return BulkTasksResultSchema.parse({ results });
}
