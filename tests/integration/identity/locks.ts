import { pool, type PoolClient } from "@polka/db";
import { waitFor } from "../../helpers.js";
// Runs change() in a transaction that stays open until the request is waiting for one of its locks,
// then commits it: the request has authenticated with the old state and must act on the new one.
export async function commitWhileWaiting<T>(
  change: (c: PoolClient) => Promise<unknown>,
  send: () => Promise<T>,
): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await change(c);
    const holder = (await c.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
    const pending = send();
    await waitFor(
      async () =>
        !!(await pool.query("SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))", [holder]))
          .rowCount,
    );
    await c.query("COMMIT");
    return await pending;
  } catch (error) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}
