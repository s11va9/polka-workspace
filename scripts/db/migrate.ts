import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pool } from "@polka/db";
const c = await pool.connect();
try {
  await c.query("SELECT pg_advisory_lock(hashtext('polka_schema_migrations'))");
  await c.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())",
  );
  for (const name of (await readdir("packages/db/migrations")).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = await readFile("packages/db/migrations/" + name, "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const previous = await c.query<{ checksum: string }>(
      "SELECT checksum FROM schema_migrations WHERE name=$1",
      [name],
    );
    if (previous.rows[0]) {
      if (previous.rows[0].checksum !== checksum) throw new Error("Applied migration was modified: " + name);
      continue;
    }
    await c.query("BEGIN");
    try {
      await c.query("SET LOCAL lock_timeout='5s'");
      await c.query(sql);
      await c.query("INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)", [name, checksum]);
      await c.query("COMMIT");
      console.log("Applied " + name);
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    }
  }
} finally {
  await c.query("SELECT pg_advisory_unlock(hashtext('polka_schema_migrations'))");
  c.release();
  await pool.end();
}
