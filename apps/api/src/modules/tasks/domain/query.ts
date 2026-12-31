import { DomainError } from "@polka/kernel";
import {
  Id,
  TaskStatus,
  TaskPriority,
  TaskType,
  type QueryPredicate,
  type QuerySpec,
} from "@polka/contracts";
export const normalizeTaskKey = (value: string) => value.replace(/[‐‑‒–—−]/g, "-");
export function validateQuery(spec: QuerySpec) {
  for (const p of [...spec.all, ...spec.any]) {
    if (p.kind === "choice") {
      if (p.op !== "empty" && !p.values.length)
        throw new DomainError("invalid_query", 400, "Выберите значение фильтра");
      const schema =
        p.field === "status"
          ? TaskStatus
          : p.field === "priority"
            ? TaskPriority
            : p.field === "type"
              ? TaskType
              : Id;
      if (p.values.some((v) => !schema.safeParse(v).success))
        throw new DomainError("invalid_query", 400, "Недопустимое значение фильтра");
    }
    if (p.kind === "date" && p.op !== "empty" && !p.value)
      throw new DomainError("invalid_query", 400, "Укажите дату");
  }
}
export function compileQuery(
  spec: QuerySpec,
  values: unknown[],
  currentSprints: ReadonlyMap<string, string[]> = new Map(),
) {
  const bind = (v: unknown) => {
    values.push(v);
    return "$" + values.length;
  };
  const like = (s: string) => "%" + s.replace(/[\\%_]/g, "\\$&") + "%";
  const compile = (p: QueryPredicate): string => {
    if (p.kind === "text") {
      if (p.field === "titleOrKey") {
        const operator = p.op === "eq" ? "=" : "ILIKE";
        const value = (text: string) => bind(p.op === "eq" ? text : like(text));
        return `(t.title ${operator} ${value(p.value)} OR (s.prefix||'-'||t.number) ${operator} ${value(normalizeTaskKey(p.value))})`;
      }
      const col = p.field === "title" ? "t.title" : "s.prefix||'-'||t.number";
      return p.op === "eq"
        ? `(${col})=${bind(p.value)}`
        : `(${col}) ILIKE ${bind(like(p.value))} ESCAPE '\\'`;
    }
    if (p.kind === "choice") {
      const relation =
        p.field === "assigneeId" ? "task_assignees" : p.field === "followerId" ? "task_followers" : null;
      if (relation) {
        const test = `EXISTS(SELECT 1 FROM ${relation} a WHERE a.task_id=t.id${p.op === "empty" ? "" : ` AND a.user_id=ANY(${bind(p.values)}::uuid[])`})`;
        return p.op === "notIn" || p.op === "empty" ? `NOT (${test})` : test;
      }
      const col = {
        status: "t.status",
        priority: "t.priority",
        type: "t.type",
        columnId: "t.column_id",
        parentId: "t.parent_id",
        createdBy: "t.created_by",
      }[p.field as "status"];
      if (p.op === "empty") return `${col} IS NULL`;
      return `${col} ${p.op === "notIn" ? "<>ALL" : "=ANY"}(${bind(p.values)}::${["status", "priority", "type"].includes(p.field) ? "text" : "uuid"}[])`;
    }
    if (p.kind === "date") {
      const col = {
        dueDate: "t.due_date",
        calendarStart: "COALESCE(t.start_date,t.due_date)",
        createdAt: "(t.created_at AT TIME ZONE 'UTC')::date",
        updatedAt: "(t.updated_at AT TIME ZONE 'UTC')::date",
      }[p.field];
      return p.op === "empty"
        ? `${col} IS NULL`
        : `${col}${{ on: "=", before: "<", onOrBefore: "<=", after: ">" }[p.op]}${bind(p.value)}::date`;
    }
    if (p.kind === "sprint") {
      const ids = currentSprints.get(p.fieldId + ":" + p.timeZone);
      if (!ids) throw new DomainError("invalid_query", 400, "Текущий спринт не разрешён");
      return `EXISTS(SELECT 1 FROM task_field_values v WHERE v.task_id=t.id AND v.field_id=${bind(p.fieldId)}::uuid AND v.value#>>'{}'=ANY(${bind(ids)}::text[]))`;
    }
    const prefix = `SELECT 1 FROM task_field_values v WHERE v.task_id=t.id AND v.field_id=${bind(p.fieldId)}::uuid`;
    if (p.op === "empty") return `NOT EXISTS(${prefix})`;
    const test =
      p.op === "contains"
        ? `v.value#>>'{}' ILIKE ${bind(like(String(p.value)))} ESCAPE '\\'`
        : `(v.value=${bind(JSON.stringify(p.value))}::jsonb OR (jsonb_typeof(v.value)='array' AND v.value @> ${bind(JSON.stringify([p.value]))}::jsonb))`;
    return `EXISTS(${prefix} AND (${test}))`;
  };
  return (
    [...spec.all.map(compile), ...(spec.any.length ? ["(" + spec.any.map(compile).join(" OR ") + ")"] : [])]
      .map((x) => "(" + x + ")")
      .join(" AND ") || "TRUE"
  );
}
export const querySort = {
  title: 't.title COLLATE "C"',
  dueDate: "t.due_date::text",
  priority: "CASE t.priority WHEN 'none' THEN '0' WHEN 'low' THEN '1' WHEN 'medium' THEN '2' ELSE '3' END",
  status: "t.status",
  createdAt: "extract(epoch from t.created_at)",
  updatedAt: "extract(epoch from t.updated_at)",
  rank: "t.board_rank",
} as const;
