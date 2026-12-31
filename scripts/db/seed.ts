import { transaction, pool } from "@polka/db";
import { FIXTURES as F } from "@polka/kernel";
import { LanguageSchema, starterBoard } from "@polka/contracts";
import demo from "../dev/demo.json" with { type: "json" };
if (process.env.APP_ENV !== "development" && process.env.APP_ENV !== "test")
  throw new Error("Demo seed requires APP_ENV development or test");
const language = LanguageSchema.parse(process.env.POLKA_DEMO_LANGUAGE ?? "ru");
const sample = demo[language];
const board = starterBoard[language];
await transaction(async (c) => {
  await c.query("INSERT INTO organizations VALUES($1,$2) ON CONFLICT DO NOTHING", [
    F.organization,
    sample.brand,
  ]);
  for (const [id, name] of [
    [F.alice, sample.people.alice],
    [F.bob, sample.people.bob],
    [F.eve, sample.people.eve],
  ])
    await c.query("INSERT INTO users(id,organization_id,name) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [
      id,
      F.organization,
      name,
    ]);
  for (const [id, name] of [
    [F.project, sample.project],
    [F.privateProject, sample.privateProject],
  ]) {
    const inserted = await c.query("INSERT INTO projects VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [
      id,
      F.organization,
      name,
    ]);
    if (!inserted.rowCount || language === "ru") continue;
    await c.query(
      `WITH initial AS (
        UPDATE project_boards SET name=$2 WHERE project_id=$1 AND position=0 RETURNING id
      )
      UPDATE board_columns SET name=($3::text[])[position+1]
      WHERE board_id IN (SELECT id FROM initial) AND position BETWEEN 0 AND 3`,
      [id, board.name, board.columns],
    );
  }
  for (const [project, user, role] of [
    [F.project, F.alice, "manager"],
    [F.project, F.bob, "member"],
    [F.privateProject, F.eve, "manager"],
  ])
    await c.query("INSERT INTO project_members VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [
      project,
      user,
      role,
    ]);
  await c.query("INSERT INTO pages VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [
    F.page,
    F.organization,
    F.project,
    sample.page,
  ]);
  await c.query(
    "INSERT INTO tasks(id,organization_id,project_id,title) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    ["00000000-0000-4000-8000-000000000401", F.organization, F.project, sample.task],
  );
});
await pool.end();
console.log("Demo fixtures ready (no real corporate data)");
