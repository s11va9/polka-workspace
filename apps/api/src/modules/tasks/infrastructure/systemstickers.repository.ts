import { pool, type PoolClient } from "@polka/db";
import { clockView, type ClockState } from "../domain/systemstickers.js";
import type { TaskClock } from "@polka/contracts";
type Db = typeof pool | PoolClient;
export type ClockRow = ClockState & { task_id: string };
export async function now(c: Db) {
  return (await c.query<{ now: Date }>("SELECT date_trunc('milliseconds',clock_timestamp()) AS now")).rows[0]!
    .now;
}
export async function find(c: PoolClient, taskId: string, kind: string) {
  return (
    await c.query<ClockRow>("SELECT * FROM task_clocks WHERE task_id=$1 AND kind=$2 FOR UPDATE", [
      taskId,
      kind,
    ])
  ).rows[0];
}
// Caller supplies IDs already selected through canonical current task access.
// One bounded batch for a board/list/card; no per-card query or title leak.
export async function clockViews(c: Db, ids: string[]) {
  const map = new Map<string, TaskClock[]>();
  if (!ids.length) return map;
  const rows = (
    await c.query<ClockRow & { server_at: Date }>(
      "SELECT *,date_trunc('milliseconds',clock_timestamp()) AS server_at FROM task_clocks WHERE task_id=ANY($1::uuid[]) ORDER BY kind",
      [ids],
    )
  ).rows;
  for (const row of rows)
    map.set(row.task_id, [...(map.get(row.task_id) ?? []), clockView(row, row.server_at)]);
  return map;
}
