import { SQL } from "drizzle-orm";
import { getTableConfig, PgDialect, type PgTable } from "drizzle-orm/pg-core";
import type { Pool, PoolClient } from "pg";
type ColumnRecord = {
  name: string;
  type: string;
  not_null: boolean;
  default_value: string | null;
  generated: string;
  primary_key: boolean;
};
function normalizeDefault(value: string | null): string | null {
  if (value === null) return null;
  return value.trim().replace(/::(?:text|character varying)\b/g, "");
}
function declaredDefault(value: unknown): string | null {
  if (value === undefined) return null;
  if (value instanceof SQL) {
    const query = new PgDialect().sqlToQuery(value);
    if (query.params.length) throw new Error("Schema drift: parameterized defaults require normalization");
    return normalizeDefault(query.sql);
  }
  if (typeof value === "string") return "'" + value.replaceAll("'", "''") + "'";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  throw new Error("Schema drift: unsupported default declaration");
}
// Compare declared tables with the database after applying immutable SQL migrations.
// This checks columns, types, nullability, defaults and primary keys; FK/check/index
// equivalence requires additional validators before introducing those Drizzle declarations.
export async function schemaDrift(
  table: PgTable,
  database: Pool | PoolClient,
  schema = "public",
): Promise<string[]> {
  const config = getTableConfig(table);
  const result = await database.query<ColumnRecord>(
    `
    SELECT a.attname AS name, format_type(a.atttypid,a.atttypmod) AS type,
      a.attnotnull AS not_null, pg_get_expr(d.adbin,d.adrelid) AS default_value, a.attgenerated AS generated,
      EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid=c.oid AND i.indisprimary AND a.attnum=ANY(i.indkey)) AS primary_key
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.oid
      LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE n.nspname=$1 AND c.relname=$2 AND a.attnum>0 AND NOT a.attisdropped
    ORDER BY a.attnum`,
    [schema, config.name],
  );
  const actual = new Map(result.rows.map((column) => [column.name, column]));
  const errors: string[] = [];
  const primary = new Set(config.primaryKeys.flatMap((key) => key.columns.map((column) => column.name)));
  for (const column of config.columns) {
    const found = actual.get(column.name);
    if (!found) {
      errors.push(`${config.name}.${column.name}: missing column`);
      continue;
    }
    actual.delete(column.name);
    if (found.type.replace(/,\s*/g, ",") !== column.getSQLType().replace(/,\s*/g, ","))
      errors.push(`${config.name}.${column.name}: type ${found.type} != ${column.getSQLType()}`);
    if (found.not_null !== column.notNull) errors.push(`${config.name}.${column.name}: nullability differs`);
    if (column.generated) {
      const expression = declaredDefault(column.generated.as);
      const normalize = (value: string | null) => normalizeDefault(value)?.replace(/\s+/g, "").toLowerCase();
      if (found.generated !== "s" || normalize(found.default_value) !== normalize(expression))
        errors.push(`${config.name}.${column.name}: generated expression differs`);
    } else if (found.generated || normalizeDefault(found.default_value) !== declaredDefault(column.default))
      errors.push(`${config.name}.${column.name}: default differs`);
    if (found.primary_key !== (column.primary || primary.has(column.name)))
      errors.push(`${config.name}.${column.name}: primary key differs`);
  }
  for (const name of actual.keys()) errors.push(`${config.name}.${name}: undeclared column`);
  return errors;
}
