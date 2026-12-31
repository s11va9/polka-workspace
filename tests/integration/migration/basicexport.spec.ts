import { randomUUID } from "node:crypto";
import { afterAll, test, expect } from "vitest";
import { pool } from "@polka/db";
import { ExportRunSchema, TaskCardSchema, DatabaseResultSchema, DatabaseSchema } from "@polka/contracts";
import {
  token,
  request,
  command,
  scratchProject,
  dropScratchProject,
  waitFor,
  collab,
  insertDocumentProbe,
  durable,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
async function start(
  jwt: string,
  kind: "project" | "database" | "page",
  id: string,
  format: "csv" | "json" | "markdown",
  cid = randomUUID(),
  language?: string,
) {
  const res = await request("/api/v1/exports", jwt, "POST", {
    commandId: cid,
    language,
    payload: { kind, id, format },
  });
  expect(res.status).toBe(202);
  return ExportRunSchema.parse(await res.json());
}
async function ready(jwt: string, id: string) {
  let row;
  await waitFor(async () => {
    const r = await request("/api/v1/exports/" + id, jwt);
    expect(r.status).toBe(200);
    row = ExportRunSchema.parse(await r.json());
    if (row.state === "failed") throw new Error("Export failed: " + row.error);
    return row.state === "ready";
  }, 25000);
  return row!;
}
async function cleanup(projectId: string) {
  await pool.query("DELETE FROM export_runs WHERE scope_project_id=$1", [projectId]);
  await dropScratchProject(projectId);
}
test("real async CSV/JSON across multiple batches; canonical structure, CSV safety, CID and current capability at download", async () => {
  const jwt = await token(),
    bob = await token("bob"),
    f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]);
  try {
    const created = await request(
      "/api/v1/tasks",
      jwt,
      "POST",
      command({ projectId: f.projectId, title: "=SUM(1,2)" }),
    );
    expect(created.status).toBe(201);
    const task = TaskCardSchema.parse(await created.json());
    await pool.query(
      "INSERT INTO tasks(id,organization_id,project_id,board_id,column_id,title,status,created_by) SELECT gen_random_uuid(),$1,$2,$3,$4,'Экспорт '||n,'todo',$5 FROM generate_series(1,430) n",
      [FIXTURES.organization, f.projectId, task.boardId, task.columnId, FIXTURES.alice],
    );
    const cid = randomUUID(),
      run = await start(jwt, "project", f.projectId, "csv", cid, "ru");
    const repeated = await start(jwt, "project", f.projectId, "csv", cid, "ru");
    expect(repeated.id).toBe(run.id);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM outbox_events WHERE event->>'aggregateId'=$1 AND event->>'eventType'='export.requested'",
          [run.id],
        )
      ).rows[0].n,
    ).toBe(1);
    expect(
      (
        await request("/api/v1/exports", jwt, "POST", {
          commandId: cid,
          payload: { kind: "project", id: f.projectId, format: "json" },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(
          "/api/v1/exports",
          bob,
          "POST",
          command({ kind: "project", id: f.projectId, format: "csv" }),
        )
      ).status,
    ).toBe(403);
    expect((await request("/api/v1/exports/" + run.id, bob)).status).toBe(404);
    const done = await ready(jwt, run.id);
    expect(done.processed).toBe(431);
    const file = await request("/api/v1/exports/" + run.id + "/download", jwt);
    expect(file.status).toBe(200);
    expect(file.headers.get("cache-control")).toContain("no-store");
    const csv = await file.text();
    expect(csv).toContain("'=SUM(1,2)");
    expect(csv).toContain(task.id);
    expect(csv).toContain('"Ключ"');
    const j = await start(jwt, "project", f.projectId, "json", randomUUID(), "zh-CN");
    await ready(jwt, j.id);
    const data = await (await request("/api/v1/exports/" + j.id + "/download", jwt)).json();
    expect(data.items).toHaveLength(431);
    expect(data.language).toBe("zh-CN");
    expect(data.labels.columns.status).toBe("状态");
    expect(data.labels.values.priority.high).toBe("高");
    expect(data.warnings.join(" ")).toContain("任务");
    expect(data.items.find((i: { id: string }) => i.id === task.id).status).toBe(task.status);
    expect(data.items.find((i: { id: string }) => i.id === task.id).key).toBe(task.key);
    await pool.query("UPDATE project_members SET role='member' WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.alice,
    ]);
    expect((await request("/api/v1/exports/" + run.id + "/download", jwt)).status).toBe(403);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.alice,
    ]);
    expect((await request("/api/v1/exports/" + run.id, jwt)).status).toBe(404);
  } finally {
    await cleanup(f.projectId);
  }
}, 60000);
test("keeps a job's language across retries and lists every language for the same target", async () => {
  const jwt = await token();
  const f = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const payload = { kind: "project", id: f.projectId, format: "csv" };
    const create = (language: string, commandId = randomUUID()) =>
      request("/api/v1/exports", jwt, "POST", { commandId, language, payload });
    expect((await create("auto")).status).toBe(400);
    const title = "Пример · 记录 · high";
    expect(
      (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: f.projectId, title, priority: "high" }),
        )
      ).status,
    ).toBe(201);
    for (const [language, prefix, header, priority] of [
      ["en", "Polka-tasks", "Task", "High"],
      ["ru", "Полка-задачи", "Задача", "Высокий"],
      ["zh-CN", "波尔卡-任务", "任务", "高"],
    ] as const) {
      const cid = randomUUID();
      const job = ExportRunSchema.parse(await (await create(language, cid)).json());
      expect((await create(language === "ru" ? "en" : "ru", cid)).status).toBe(409);
      const done = await ready(jwt, job.id);
      expect(done.language).toBe(language);
      const file = await request("/api/v1/exports/" + job.id + "/download", jwt);
      expect(file.headers.get("content-language")).toBe(language);
      expect(file.headers.get("content-disposition")).toContain(
        "filename*=UTF-8''" + encodeURIComponent(prefix),
      );
      const content = await file.text();
      expect(content).toContain('"' + header + '"');
      expect(content).toContain('"' + priority + '"');
      expect(content).toContain(title);
    }
    const history = await (await request("/api/v1/exports?" + new URLSearchParams(payload), jwt)).json();
    expect(history.map((job: { language: string }) => job.language).sort()).toEqual(["en", "ru", "zh-CN"]);
  } finally {
    await cleanup(f.projectId);
  }
}, 60000);
test("Markdown uses durable document data; source scope move and session revoke invalidate authenticated artifact access", async () => {
  const jwt = await token(),
    f = await scratchProject([[FIXTURES.alice, "manager"]], "Экспорт документа");
  let socket: Awaited<ReturnType<typeof collab>> | undefined;
  try {
    socket = await collab(jwt, f.pageId);
    insertDocumentProbe(socket.provider.document, "Подтверждённый текст");
    await waitFor(() => Promise.resolve(!socket!.provider.hasUnsyncedChanges));
    await durable(socket.provider);
    const run = await start(jwt, "page", f.pageId, "markdown", randomUUID(), "zh-CN");
    await ready(jwt, run.id);
    const result = await request("/api/v1/exports/" + run.id + "/download", jwt);
    expect(result.status).toBe(200);
    expect(result.headers.get("content-disposition")).toContain(encodeURIComponent("波尔卡-文档"));
    expect(await result.text()).toContain("Подтверждённый текст");
    socket.close();
    socket = undefined;
    const sid = (JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString()) as { sid: string }).sid;
    await pool.query(
      "INSERT INTO revoked_sessions(sid,expires_at) VALUES($1,now()+interval '1 hour') ON CONFLICT DO NOTHING",
      [sid],
    );
    try {
      expect((await request("/api/v1/exports/" + run.id + "/download", jwt)).status).toBe(401);
    } finally {
      await pool.query("DELETE FROM revoked_sessions WHERE sid=$1", [sid]);
    }
    const move = await request(
      "/api/v1/pages/" + f.pageId + "/commands",
      jwt,
      "POST",
      command({ action: "move", projectId: null, parentId: null, beforeId: null }, 1),
    );
    expect(move.status).toBe(201);
    expect((await request("/api/v1/exports/" + run.id + "/download", jwt)).status).toBe(403);
    const listed = await request(
      "/api/v1/exports?" + new URLSearchParams({ kind: "page", id: f.pageId, format: "markdown" }),
      jwt,
    );
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual([]);
  } finally {
    socket?.close();
    await pool.query("DELETE FROM export_runs WHERE source_page_id=$1", [f.pageId]);
    await pool.query("UPDATE pages SET project_id=$2,owner_id=NULL WHERE id=$1 AND project_id IS NULL", [
      f.pageId,
      f.projectId,
    ]);
    await cleanup(f.projectId);
  }
}, 60000);
test("database preserves property/option IDs and safe CSV headers; artifact expiry and cancellation CAS", async () => {
  const jwt = await token(),
    f = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const created = await request(
      "/api/v1/databases",
      jwt,
      "POST",
      command({ sourcePageId: f.pageId, title: "Реестр" }),
    );
    expect(created.status).toBe(201);
    const db = DatabaseResultSchema.parse(await created.json());
    const add = await request(
      "/api/v1/databases/" + db.id + "/commands",
      jwt,
      "POST",
      command({ action: "add", name: "=FORMULA", type: "text", options: [] }, db.version),
    );
    expect(add.status).toBe(201);
    const card = DatabaseSchema.parse(await (await request("/api/v1/databases/" + db.id, jwt)).json());
    const field = card.properties.find((p) => p.name === "=FORMULA")!;
    const record = await request("/api/v1/databases/" + db.id + "/records", jwt, "POST", {
      commandId: randomUUID(),
      expectedSchemaVersion: card.version,
      payload: { title: "Запись", values: { [field.id]: "@malicious" } },
    });
    expect(record.status).toBe(201);
    const csvRun = await start(jwt, "database", db.id, "csv", randomUUID(), "en");
    await ready(jwt, csvRun.id);
    const csv = await (await request("/api/v1/exports/" + csvRun.id + "/download", jwt)).text();
    expect(csv).toContain("'=FORMULA");
    expect(csv).toContain('"Page ID","Title","Version"');
    expect(csv).toContain("'@malicious");
    const jsonRun = await start(jwt, "database", db.id, "json");
    const done = await ready(jwt, jsonRun.id);
    const json = await (await request("/api/v1/exports/" + jsonRun.id + "/download", jwt)).json();
    expect(json.properties.find((p: { id: string }) => p.id === field.id).name).toBe("=FORMULA");
    expect(json.items[0].values[field.id]).toBe("@malicious");
    expect(
      (
        await request("/api/v1/exports/" + done.id + "/cancel", jwt, "POST", {
          commandId: randomUUID(),
          expectedVersion: 1,
        })
      ).status,
    ).toBe(409);
    const cancel = { commandId: randomUUID(), expectedVersion: done.version };
    expect((await request("/api/v1/exports/" + done.id + "/cancel", jwt, "POST", cancel)).status).toBe(200);
    expect((await request("/api/v1/exports/" + done.id + "/cancel", jwt, "POST", cancel)).status).toBe(200);
    expect((await request("/api/v1/exports/" + done.id + "/download", jwt)).status).toBe(409);
    await pool.query("UPDATE export_runs SET expires_at=now()-interval '1 second' WHERE id=$1", [csvRun.id]);
    expect((await request("/api/v1/exports/" + csvRun.id + "/download", jwt)).status).toBe(409);
  } finally {
    await cleanup(f.projectId);
  }
}, 60000);
