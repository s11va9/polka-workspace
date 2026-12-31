import { pool } from "@polka/db";
// F-007: the administrators' journal keeps three calendar months (UTC). Older entries are deleted in
// batches, so one run never holds long locks; the outcome of every run is kept in job_runs, and a
// failing run is logged and counted rather than silent. Backups are a separate decision (F-037).
export const RETENTION_JOB = "audit_log_retention";
const BATCH = 1000;
type Database = { query: typeof pool.query };
export async function retainJournal(database: Database = pool) {
  try {
    let deleted = 0;
    for (;;) {
      const r = await database.query(
        "DELETE FROM audit_log WHERE id IN (SELECT id FROM audit_log WHERE occurred_at < ((now() AT TIME ZONE 'UTC') - interval '3 months') AT TIME ZONE 'UTC' ORDER BY occurred_at LIMIT $1)",
        [BATCH],
      );
      deleted += r.rowCount ?? 0;
      if ((r.rowCount ?? 0) < BATCH) break;
    }
    await database.query(
      "INSERT INTO job_runs(job,last_success_at,consecutive_failures,last_result) VALUES($1,now(),0,$2) ON CONFLICT (job) DO UPDATE SET last_success_at=now(),consecutive_failures=0,last_result=EXCLUDED.last_result",
      [RETENTION_JOB, JSON.stringify({ deleted })],
    );
    return deleted;
  } catch (error) {
    console.error("audit_retention_failed");
    await database
      .query(
        "INSERT INTO job_runs(job,last_failure_at,consecutive_failures) VALUES($1,now(),1) ON CONFLICT (job) DO UPDATE SET last_failure_at=now(),consecutive_failures=job_runs.consecutive_failures+1",
        [RETENTION_JOB],
      )
      .catch(() => console.error("job_run_record_failed"));
    throw error;
  }
}
