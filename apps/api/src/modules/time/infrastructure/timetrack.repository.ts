import type { PoolClient } from "@polka/db";
export type TimerRow = {
  id: string;
  organization_id: string;
  project_id: string;
  task_id: string;
  author_id: string;
  started_at: Date;
  stopped_at: Date | null;
  cancelled_at: Date | null;
  version: number;
};
export type EntryRow = {
  id: string;
  organization_id: string;
  project_id: string;
  task_id: string;
  author_id: string;
  timer_id: string | null;
  started_at: Date;
  ended_at: Date;
  duration_seconds: string;
  note: string;
  voided: boolean;
  version: number;
  created_at: Date;
  updated_at: Date;
  cursor_at?: string;
};
export async function clock(c: PoolClient) {
  return (await c.query<{ now: Date }>("SELECT date_trunc('second',clock_timestamp()) AS now")).rows[0]!.now;
}
export async function active(c: PoolClient, userId: string) {
  return (
    await c.query<TimerRow>(
      "SELECT * FROM time_timers WHERE author_id=$1 AND stopped_at IS NULL AND cancelled_at IS NULL",
      [userId],
    )
  ).rows[0];
}
export async function timer(c: PoolClient, organizationId: string, userId: string, id: string) {
  return (
    await c.query<TimerRow>("SELECT * FROM time_timers WHERE id=$1 AND organization_id=$2 AND author_id=$3", [
      id,
      organizationId,
      userId,
    ])
  ).rows[0];
}
export async function entry(c: PoolClient, organizationId: string, id: string, lock = false) {
  return (
    await c.query<EntryRow>(
      `SELECT * FROM time_entries WHERE id=$1 AND organization_id=$2 ${lock ? "FOR UPDATE" : ""}`,
      [id, organizationId],
    )
  ).rows[0];
}
export async function insertEntry(
  c: PoolClient,
  v: {
    id: string;
    organizationId: string;
    projectId: string;
    taskId: string;
    authorId: string;
    timerId?: string;
    start: Date;
    end: Date;
    seconds: number;
    note: string;
  },
) {
  await c.query(
    "INSERT INTO time_entries(id,organization_id,project_id,task_id,author_id,timer_id,started_at,ended_at,duration_seconds,note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
    [
      v.id,
      v.organizationId,
      v.projectId,
      v.taskId,
      v.authorId,
      v.timerId ?? null,
      v.start,
      v.end,
      v.seconds,
      v.note,
    ],
  );
  return (await entry(c, v.organizationId, v.id))!;
}
export async function list(c: PoolClient, taskId: string, cursor?: { at: string; id: string }) {
  return (
    await c.query<EntryRow>(
      `SELECT *,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at FROM time_entries WHERE task_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid)) ORDER BY created_at DESC,id DESC LIMIT 51`,
      [taskId, cursor?.at ?? null, cursor?.id ?? null],
    )
  ).rows;
}
