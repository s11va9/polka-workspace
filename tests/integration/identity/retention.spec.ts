import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { FIXTURES } from "@polka/kernel";
import { retainJournal, RETENTION_JOB } from "../../../apps/worker/src/retention.js";
afterAll(() => pool.end());
// F-007: three calendar months of journal, deleted by a job whose failures are counted.
async function entry(age: string) {
  const id = randomUUID();
  await pool.query(
    "INSERT INTO audit_log(id,organization_id,occurred_at,actor_type,action,object_type,object_id) VALUES($1,$2,now()-$3::interval,'system','retention.probe','organization',$2)",
    [id, FIXTURES.organization, age],
  );
  return id;
}
const exists = async (id: string) =>
  (await pool.query("SELECT 1 FROM audit_log WHERE id=$1", [id])).rowCount === 1;
it("deletes journal entries older than three calendar months and records the run", async () => {
  const old = await entry("3 months 1 day"),
    recent = await entry("3 months -1 day");
  expect(await retainJournal()).toBeGreaterThanOrEqual(1);
  expect(await exists(old)).toBe(false);
  expect(await exists(recent)).toBe(true);
  const run = await pool.query("SELECT consecutive_failures,last_result FROM job_runs WHERE job=$1", [
    RETENTION_JOB,
  ]);
  expect(run.rows[0].consecutive_failures).toBe(0);
  expect(run.rows[0].last_result.deleted).toBeGreaterThanOrEqual(1);
  await pool.query("DELETE FROM audit_log WHERE id=$1", [recent]);
});
it("counts a failed run instead of failing silently", async () => {
  const before = await pool.query("SELECT consecutive_failures FROM job_runs WHERE job=$1", [RETENTION_JOB]);
  const broken = {
    query: ((sql: string, params: unknown[]) =>
      sql.startsWith("DELETE")
        ? Promise.reject(new Error("synthetic"))
        : pool.query(sql, params)) as typeof pool.query,
  };
  await expect(retainJournal(broken)).rejects.toThrow("synthetic");
  const after = await pool.query("SELECT consecutive_failures,last_failure_at FROM job_runs WHERE job=$1", [
    RETENTION_JOB,
  ]);
  expect(after.rows[0].consecutive_failures).toBe((before.rows[0]?.consecutive_failures ?? 0) + 1);
  expect(after.rows[0].last_failure_at).not.toBeNull();
  await retainJournal();
});
