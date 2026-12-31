import { test, expect, afterAll } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
afterAll(() => db.end());
test("file manifest enforces canonical task/project identity, leases and clean-state metadata in real SQL", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    q = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  const jwt = await token(),
    id = randomUUID();
  const make = async (projectId: string) =>
    TaskCardSchema.parse(
      await (
        await request("/api/v1/tasks", jwt, "POST", command({ projectId, title: "Источник вложения" }))
      ).json(),
    );
  try {
    const t = await make(p.projectId),
      foreign = await make(q.projectId);
    const insert = (task: string) =>
      db.query(
        "INSERT INTO uploads(id,project_id,task_id,actor_id,object_key,filename,content_type,size,state,expected_sha256) VALUES($1,$2,$3,$4,$5,'probe.txt','text/plain',10,'preparing',$6)",
        [id, p.projectId, task, FIXTURES.alice, "pending/test/" + id, "a".repeat(64)],
      );
    await expect(insert(foreign.id)).rejects.toMatchObject({
      code: "23503",
      constraint: "uploads_task_source",
    });
    await insert(t.id);
    await expect(db.query("UPDATE uploads SET state='available' WHERE id=$1", [id])).rejects.toMatchObject({
      code: "23514",
      constraint: "uploads_available_check",
    });
    await expect(
      db.query("UPDATE uploads SET state='available',scanner_engine='test/fixture' WHERE id=$1", [id]),
    ).rejects.toMatchObject({ code: "23514", constraint: "uploads_available_check" });
    await expect(
      db.query("UPDATE uploads SET lease_token=$2 WHERE id=$1", [id, randomUUID()]),
    ).rejects.toMatchObject({ code: "23514", constraint: "uploads_lease_pair" });
    await db.query("UPDATE uploads SET lease_token=$2,lease_until=now()+interval '30 seconds' WHERE id=$1", [
      id,
      randomUUID(),
    ]);
    const { rows } = await db.query("SELECT version,expected_sha256,upload_id FROM uploads WHERE id=$1", [
      id,
    ]);
    expect(rows[0]).toEqual({ version: 1, expected_sha256: "a".repeat(64), upload_id: null });
  } finally {
    await dropScratchProject(p.projectId, db);
    await dropScratchProject(q.projectId, db);
  }
});
test("durable operation intent is unique for actor/type/client ID across upload IDs and cannot freeze success plus failure", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    ids = [randomUUID(), randomUUID()],
    commandId = randomUUID();
  try {
    for (const id of ids)
      await db.query(
        "INSERT INTO uploads(id,project_id,actor_id,object_key,filename,content_type,size,state) VALUES($1,$2,$3,$4,'probe.txt','text/plain',10,'preparing')",
        [id, p.projectId, FIXTURES.alice, "pending/test/" + id],
      );
    const insert = (id: string) =>
      db.query(
        "INSERT INTO upload_operations(actor_id,command_type,command_id,upload_id,fingerprint) VALUES($1,'complete',$2,$3,$4)",
        [FIXTURES.alice, commandId, id, "b".repeat(64)],
      );
    await insert(ids[0]!);
    await expect(insert(ids[1]!)).rejects.toMatchObject({ code: "23505" });
    await expect(
      db.query(
        "UPDATE upload_operations SET result='{}',error_code='conflict',error_status=409 WHERE actor_id=$1 AND command_id=$2",
        [FIXTURES.alice, commandId],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await db.query("UPDATE upload_operations SET result='{}' WHERE actor_id=$1 AND command_id=$2", [
      FIXTURES.alice,
      commandId,
    ]);
  } finally {
    await dropScratchProject(p.projectId, db);
  }
});
