import { it, expect, afterAll } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
afterAll(() => pool.end());
// F-009 migration on data that exists before it (the dev stand has tasks without numbers): every
// earlier migration runs in a throwaway schema, tasks of two organizations are created the S00 way,
// then 0006 numbers them and the trigger continues each organization's sequence. Rolled back at the end.
it("numbers existing tasks per organization and continues the sequence for new ones", async () => {
  const dir = "packages/db/migrations";
  const files = (await readdir(dir)).filter((n) => n.endsWith(".sql")).sort();
  const at = files.indexOf("0006_task_card.sql");
  expect(at).toBeGreaterThan(0);
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const schema = "polka_migration_" + randomUUID().replaceAll("-", "");
    await c.query(`CREATE SCHEMA "${schema}"`);
    await c.query(`SET LOCAL search_path TO "${schema}"`);
    for (const name of files.slice(0, at)) await c.query(await readFile(`${dir}/${name}`, "utf8"));
    const [orgA, orgB, project, projectB] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await c.query("INSERT INTO organizations(id,name) VALUES($1,'A'),($2,'B')", [orgA, orgB]);
    await c.query("INSERT INTO projects(id,organization_id,name) VALUES($1,$2,'A'),($3,$4,'B')", [
      project,
      orgA,
      projectB,
      orgB,
    ]);
    const old = async (organizationId: string, projectId: string, minutesAgo: number) => {
      const id = randomUUID();
      await c.query(
        "INSERT INTO tasks(id,organization_id,project_id,title,updated_at) VALUES($1,$2,$3,'Старая',now()-$4::int*interval '1 minute')",
        [id, organizationId, projectId, minutesAgo],
      );
      return id;
    };
    const a1 = await old(orgA, project, 30);
    const a2 = await old(orgA, project, 10);
    const b1 = await old(orgB, projectB, 20);
    await c.query(await readFile(`${dir}/0006_task_card.sql`, "utf8"));
    const numbers = async () =>
      Object.fromEntries(
        (await c.query<{ id: string; n: string }>("SELECT id,number::text AS n FROM tasks")).rows.map((r) => [
          r.id,
          Number(r.n),
        ]),
      );
    expect(await numbers()).toEqual({ [a1]: 1, [a2]: 2, [b1]: 1 });
    const created = await c.query<{ created_at: Date; updated_at: Date }>(
      "SELECT created_at,updated_at FROM tasks WHERE id=$1",
      [a1],
    );
    expect(created.rows[0]!.created_at).toEqual(created.rows[0]!.updated_at);
    const a3 = await old(orgA, project, 0);
    const b2 = await old(orgB, projectB, 0);
    expect(await numbers()).toMatchObject({ [a3]: 3, [b2]: 2 });
    const prefixes = await c.query(
      "SELECT organization_id,prefix,last_number::int FROM task_sequences ORDER BY last_number",
    );
    expect(prefixes.rows).toEqual(
      expect.arrayContaining([
        { organization_id: orgA, prefix: "PLK", last_number: 3 },
        { organization_id: orgB, prefix: "PLK", last_number: 2 },
      ]),
    );
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
});
