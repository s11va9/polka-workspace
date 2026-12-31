import type { PoolClient } from "@polka/db";
import { NumberTotalSchema, type NumberTotal } from "@polka/contracts";
import { from } from "../infrastructure/task.repository.js";
// Reuse the caller's canonical ACL/board/lifecycle/filter WHERE before cursor/limit.
// The SQL fragment comes only from owned query builders; never from request text.
export async function numberTotals(c: PoolClient, where: string, values: unknown[]): Promise<NumberTotal[]> {
  const rows = (
    await c.query<{ column_id: string; field_id: string; name: string; sum: string; value_count: number }>(
      `SELECT t.column_id,v.field_id,f.name,
 sum(CASE WHEN jsonb_typeof(v.value)='number' THEN (v.value#>>'{}')::numeric ELSE 0 END)::text AS sum,
 count(*)::int AS value_count ${from}
 JOIN task_field_values v ON v.task_id=t.id
 JOIN task_field_definitions f ON f.id=v.field_id AND f.project_id=t.project_id
 WHERE (${where}) AND f.type='number' AND f.archived_at IS NULL AND f.show_on_card
 AND jsonb_typeof(v.value)='number'
 GROUP BY t.column_id,v.field_id,f.name ORDER BY t.column_id,v.field_id`,
      values,
    )
  ).rows;
  return rows.map((row) =>
    NumberTotalSchema.parse({
      columnId: row.column_id,
      fieldId: row.field_id,
      name: row.name,
      sum: row.sum,
      values: row.value_count,
    }),
  );
}
