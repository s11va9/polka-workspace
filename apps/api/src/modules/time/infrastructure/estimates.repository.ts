import type { PoolClient } from "@polka/db";
// The caller passes only task IDs already authorized in this transaction.
export async function estimatesForTasks(c: PoolClient, organizationId: string, ids: string[]) {
  const values = await c.query<{ task_id: string; seconds: number }>(
    "SELECT task_id,estimate_seconds::int AS seconds FROM task_estimates WHERE organization_id=$1 AND task_id=ANY($2::uuid[]) AND estimate_seconds IS NOT NULL",
    [organizationId, ids],
  );
  return new Map(values.rows.map((row) => [row.task_id, row.seconds]));
}
export async function estimate(c: PoolClient, taskId: string) {
  const r = (
    await c.query<{ estimate_seconds: string | null; version: number }>(
      "SELECT estimate_seconds,version FROM task_estimates WHERE task_id=$1",
      [taskId],
    )
  ).rows[0];
  return {
    taskId,
    estimateSeconds: r?.estimate_seconds === null || !r ? null : Number(r.estimate_seconds),
    version: r?.version ?? 0,
  };
}
// The Tasks application port supplies the guarded source relation. No Task-private SQL here.
export async function report(c: PoolClient, sources: string, values: unknown[]) {
  const result = await c.query<{ data: Record<string, unknown> }>(
    `
 WITH sources AS MATERIALIZED (${sources}), bounds AS (
 SELECT $3::date::timestamp AT TIME ZONE $5 AS lo,($4::date+1)::timestamp AT TIME ZONE $5 AS hi
 ), in_period AS MATERIALIZED (
 SELECT e.id,e.version,e.task_id,e.author_id,e.started_at,e.ended_at,
 extract(epoch FROM least(e.ended_at,b.hi)-greatest(e.started_at,b.lo))::bigint AS seconds
 FROM time_entries e JOIN sources s ON s.id=e.task_id CROSS JOIN bounds b
 WHERE e.organization_id=$1 AND e.project_id=$2 AND NOT e.voided
 AND b.hi>b.lo AND e.ended_at>e.started_at AND e.started_at<b.hi AND e.ended_at>b.lo
 ), selected AS MATERIALIZED (SELECT * FROM in_period WHERE $6::uuid IS NULL OR author_id=$6
 ), task_totals AS (
 SELECT s.id,s.key,s.title,coalesce(f.seconds,0)::text AS seconds,a.estimate_seconds::text AS estimate
 FROM sources s LEFT JOIN task_estimates a ON a.task_id=s.id
 LEFT JOIN (SELECT task_id,sum(seconds) AS seconds FROM selected GROUP BY task_id) f ON f.task_id=s.id
 WHERE CASE $7::text WHEN 'missing' THEN a.estimate_seconds IS NULL
  WHEN 'actual' THEN f.seconds>0 ELSE f.seconds>0 OR a.estimate_seconds IS NOT NULL END
 ), author_totals AS (SELECT author_id,sum(seconds)::text AS seconds FROM selected GROUP BY author_id),
 summary AS (
 SELECT coalesce(sum(a.estimate_seconds),0)::text AS estimate,count(*)::int AS tasks,
 count(*) FILTER(WHERE a.estimate_seconds IS NULL)::int AS missing
 FROM sources s LEFT JOIN task_estimates a ON a.task_id=s.id
 )
 SELECT jsonb_build_object(
 'fromInstant',(SELECT to_char(lo AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM bounds),
 'toInstant',(SELECT to_char(hi AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM bounds),
 'emptyCivilInterval',(SELECT hi<=lo FROM bounds),
 'actualSeconds',(SELECT coalesce(sum(seconds),0)::text FROM selected),
 'entryCount',(SELECT count(*)::int FROM selected),
 'projectEstimateSeconds',summary.estimate,'projectTaskCount',summary.tasks,'missingEstimateCount',summary.missing,
 'taskCount',(SELECT count(*)::int FROM task_totals),'authorCount',(SELECT count(*)::int FROM author_totals),
 'authorChoices',coalesce((SELECT jsonb_agg(a.author_id ORDER BY a.author_id) FROM (SELECT DISTINCT author_id FROM in_period) a),'[]'::jsonb),
 'tasks',coalesce((SELECT jsonb_agg(jsonb_build_object('task',jsonb_build_object('id',x.id,'key',x.key,'title',x.title),'actualSeconds',x.seconds,'estimateSeconds',x.estimate) ORDER BY x.seconds::numeric DESC,lower(x.title),x.id)
 FROM (SELECT * FROM task_totals ORDER BY seconds::numeric DESC,lower(title),id LIMIT $8 OFFSET $9) x),'[]'::jsonb),
 'authors',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.author_id,'actualSeconds',x.seconds) ORDER BY x.seconds::numeric DESC,x.author_id)
 FROM (SELECT * FROM author_totals ORDER BY seconds::numeric DESC,author_id LIMIT $8 OFFSET $10) x),'[]'::jsonb),
 'entries',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'version',x.version,'task',jsonb_build_object('id',s.id,'key',s.key,'title',s.title),'authorId',x.author_id,
 'startedAt',to_char(x.started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'endedAt',to_char(x.ended_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'actualSeconds',x.seconds::text)
 ORDER BY x.started_at DESC,x.id)
 FROM (SELECT * FROM selected ORDER BY started_at DESC,id LIMIT $8 OFFSET $11) x JOIN sources s ON s.id=x.task_id),'[]'::jsonb)
 ) AS data FROM summary`,
    values,
  );
  return result.rows[0]!.data;
}
