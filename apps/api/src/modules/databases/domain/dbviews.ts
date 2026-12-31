import type { DatabaseProperty, DatabaseQuery } from "@polka/contracts";
import { invalid, validateValues } from "./database.js";
// The caller supplies only this compiler's parameters, never raw identifiers/SQL from a request.
export function compileDatabaseQuery(
  query: DatabaseQuery,
  fields: DatabaseProperty[],
  parameters: unknown[],
) {
  // Bound UTF-8 before the JSONB storage constraint; leave room for JSONB text spacing.
  if (Buffer.byteLength(JSON.stringify(query), "utf8") > 18000)
    invalid("Запрос представления превышает 18 КБ. Сократите условия.");
  const bind = (value: unknown) => {
    parameters.push(value);
    return "$" + parameters.length;
  };
  const clauses: string[] = [];
  const field = (id: string) => {
    const p = fields.find((f) => f.id === id && !f.archived);
    if (!p) return invalid("Поле фильтра отсутствует или скрыто. Исправьте представление.");
    return p;
  };
  if (query.title) clauses.push(`position(lower(${bind(query.title)}) in lower(p.title))>0`);
  for (const condition of query.conditions) {
    const f = field(condition.propertyId),
      key = bind(f.id),
      expr = `r.values -> ${key}`;
    if (["empty", "not_empty"].includes(condition.operator)) {
      if (condition.value !== null) invalid("Для пустоты не передавайте значение");
      const empty = `(${expr} IS NULL OR ${expr}='null'::jsonb)`;
      clauses.push(condition.operator === "empty" ? empty : `NOT ${empty}`);
      continue;
    }
    if (condition.value === null) invalid("Укажите значение фильтра");
    if (condition.operator === "contains") {
      if (["text", "url"].includes(f.type) && typeof condition.value === "string")
        clauses.push(`position(lower(${bind(condition.value)}) in lower(r.values ->> ${key}))>0`);
      else if (f.type === "multiselect" && typeof condition.value === "string") {
        const validated = validateValues(fields, { [f.id]: [condition.value.toLowerCase()] })[f.id];
        clauses.push(`${expr} @> ${bind(JSON.stringify(validated))}::jsonb`);
      } else invalid("Этот тип не поддерживает поиск содержимого");
    } else {
      const value = validateValues(fields, { [f.id]: condition.value })[f.id];
      if (condition.operator === "eq") {
        const param = bind(JSON.stringify(value));
        clauses.push(
          f.type === "multiselect"
            ? `(${expr} @> ${param}::jsonb AND ${expr} <@ ${param}::jsonb)`
            : `${expr}=${param}::jsonb`,
        );
      } else {
        if (!["number", "date"].includes(f.type)) invalid("Сравнение диапазона доступно для числа и даты");
        const ops = { gt: ">", gte: ">=", lt: "<", lte: "<=" };
        const op = ops[condition.operator as keyof typeof ops];
        if (!op) invalid("Недопустимый оператор");
        const left =
          f.type === "number"
            ? `CASE WHEN jsonb_typeof(${expr})='number' THEN (r.values ->> ${key})::numeric END`
            : `r.values ->> ${key}`;
        clauses.push(`(${left}) ${op} ${bind(value)}${f.type === "number" ? "::numeric" : "::text"}`);
      }
    }
  }
  if (new Set(query.sort.map((s) => s.propertyId ?? "title")).size !== query.sort.length)
    invalid("Сортировки не должны повторяться");
  const keys = query.sort.map((sort) => {
    let expr = "p.title";
    if (sort.propertyId) {
      const f = field(sort.propertyId),
        key = bind(f.id);
      if (["person", "multiselect"].includes(f.type))
        invalid(
          "Сортировка людей/нескольких вариантов будет расширена позже; используйте название или скалярное поле",
        );
      expr = `r.values ->> ${key}`;
      if (f.type === "number")
        expr = `CASE WHEN jsonb_typeof(r.values -> ${key})='number' THEN (${expr})::numeric END`;
      if (f.type === "select") expr = `array_position(${bind(f.options.map((o) => o.id))}::text[],${expr})`;
    }
    return { expr, descending: sort.direction === "desc" };
  });
  if (!keys.length) keys.push({ expr: "p.title", descending: false });
  const projections = keys.map(({ expr }, index) => `(${expr}) AS sort_${index}`);
  const order = keys.map(
    ({ descending }, index) => `w.sort_${index} ${descending ? "DESC" : "ASC"} NULLS LAST`,
  );
  const after = keys.reduceRight((rest, { descending }, index) => {
    const column = `w.sort_${index}`,
      anchor = `anchor.sort_${index}`;
    return `(${column} ${descending ? "<" : ">"} ${anchor}
      OR (${column} IS NULL AND ${anchor} IS NOT NULL)
      OR (${column} IS NOT DISTINCT FROM ${anchor} AND ${rest}))`;
  }, "w.id > anchor.id");
  return {
    where: clauses.length ? clauses.join(" AND ") : "TRUE",
    projections: projections.join(","),
    order: [...order, "w.id ASC"].join(","),
    after,
  };
}
