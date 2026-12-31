import { afterAll, beforeAll, expect, test } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import {
  TaskCardSchema,
  TaskLinksSchema,
  LinkResultSchema,
  FieldDefinitionSchema,
  z,
} from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, FIXTURES, command } from "../../helpers.js";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
let jwt: string, bob: string;
beforeAll(async () => {
  jwt = await token();
  bob = await token("bob");
});
afterAll(() => pool.end());
const setup = () =>
  scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    pool,
  );
async function task(projectId: string, title = "F012 " + randomUUID()) {
  const r = await request("/api/v1/tasks", jwt, "POST", command({ projectId, title }));
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
async function structure(id: string, jwt1 = jwt, includeStatus = false) {
  const r = await request(`/api/v1/tasks/${id}/links${includeStatus ? "?includeStatus=true" : ""}`, jwt1);
  expect(r.status).toBe(200);
  return TaskLinksSchema.parse(await r.json());
}
const add = (id: string, version: number, targetId: string, kind = "related", jwt1 = jwt) =>
  request(`/api/v1/tasks/${id}/links`, jwt1, "POST", command({ action: "add", kind, targetId }, version));
test("typed task/page links, inverse view, exact replay, stale version and duplicate rejection", async () => {
  const p = await setup();
  try {
    const a = await task(p.projectId),
      b = await task(p.projectId);
    const input = command({ action: "add", kind: "related", targetId: b.id }, a.version);
    const r = await request(`/api/v1/tasks/${a.id}/links`, jwt, "POST", input);
    expect(r.status).toBe(200);
    const saved = LinkResultSchema.parse(await r.json());
    expect(await (await request(`/api/v1/tasks/${a.id}/links`, jwt, "POST", input)).json()).toEqual(saved);
    const x = await structure(a.id),
      y = await structure(b.id);
    expect(x.links[0]?.target?.title).toBe(b.title);
    expect(y.links[0]?.direction).toBe("incoming");
    expect((await add(b.id, b.version, a.id)).status).toBe(409);
    expect((await add(a.id, a.version, p.pageId, "page")).status).toBe(409);
    expect((await add(a.id, x.version, p.pageId, "page")).status).toBe(200);
    const pages = await request(`/api/v1/projects/${p.projectId}/pages`, jwt);
    expect(pages.status).toBe(200);
    expect(await pages.json()).toEqual([
      { id: p.pageId, projectId: p.projectId, title: expect.any(String), type: "page" },
    ]);
    const current = await structure(a.id);
    expect(current.links.find((l) => l.kind === "page")?.target?.id).toBe(p.pageId);
    expect(
      (
        await request(
          `/api/v1/tasks/${a.id}/links`,
          jwt,
          "POST",
          command({ action: "remove", linkId: x.links[0]!.id }, current.version),
        )
      ).status,
    ).toBe(200);
    expect((await structure(b.id)).links).toHaveLength(0);
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
test("dependency previews distinguish a completed predecessor and preserve the original wire format", async () => {
  const p = await setup();
  try {
    const a = await task(p.projectId),
      b = await task(p.projectId);
    expect((await add(a.id, a.version, b.id, "blocks")).status).toBe(200);
    expect((await structure(b.id)).links[0]?.target).not.toHaveProperty("status");
    expect((await structure(b.id, jwt, true)).links[0]).toMatchObject({
      direction: "incoming",
      target: { id: a.id, status: "todo" },
    });
    const version = (await structure(a.id)).version;
    expect(
      (await request(`/api/v1/tasks/${a.id}`, jwt, "PATCH", command({ status: "done" }, version))).status,
    ).toBe(200);
    expect((await structure(b.id, jwt, true)).links[0]?.target?.status).toBe("done");
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
test("dependency DAG rejects self, longer cycles, reversed concurrent edge and a direct SQL cycle", async () => {
  const p = await setup();
  try {
    const [a, b, d] = await Promise.all([task(p.projectId), task(p.projectId), task(p.projectId)]);
    expect((await add(a.id, a.version, a.id, "blocks")).status).toBe(409);
    expect((await add(a.id, a.version, b.id, "blocks")).status).toBe(200);
    expect((await add(b.id, b.version, d.id, "blocks")).status).toBe(200);
    expect((await add(d.id, d.version, a.id, "blocks")).status).toBe(409);
    await expect(
      pool.query(
        "INSERT INTO task_links(id,organization_id,source_id,kind,target_task_id,created_by) VALUES($1,$2,$3,'blocks',$4,$5)",
        [randomUUID(), FIXTURES.organization, d.id, a.id, FIXTURES.alice],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    const e = await task(p.projectId),
      f = await task(p.projectId);
    const results = await Promise.all([
      add(e.id, e.version, f.id, "blocks"),
      add(f.id, f.version, e.id, "blocks"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
test("hidden, archived and deleted target previews reveal no title/key/id; replays carry no previews", async () => {
  const p = await setup(),
    other = await setup();
  try {
    const a = await task(p.projectId),
      b = await task(other.projectId, "SECRET " + randomUUID());
    const input = command({ action: "add", kind: "related", targetId: b.id }, a.version);
    expect((await request(`/api/v1/tasks/${a.id}/links`, jwt, "POST", input)).status).toBe(200);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      other.projectId,
      FIXTURES.alice,
    ]);
    const denied = await structure(a.id, jwt, true);
    expect(denied.links[0]?.target).toBeNull();
    expect(JSON.stringify(denied)).not.toContain(b.id);
    expect(JSON.stringify(denied)).not.toContain(b.title);
    const replay = await request(`/api/v1/tasks/${a.id}/links`, jwt, "POST", input);
    expect(replay.status).toBe(200);
    expect(Object.keys(await replay.json()).sort()).toEqual(["taskId", "version"]);
    expect((await request(`/api/v1/tasks/${b.id}/links`, jwt)).status).toBe(404);
    expect((await add(a.id, denied.version, b.id)).status).toBe(404);
    await pool.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'manager')", [
      other.projectId,
      FIXTURES.alice,
    ]);
    await pool.query("UPDATE projects SET archived_at=now() WHERE id=$1", [other.projectId]);
    expect((await structure(a.id, jwt, true)).links[0]?.target).toBeNull();
    await pool.query("DELETE FROM tasks WHERE id=$1", [b.id]);
    expect((await structure(a.id, jwt, true)).links[0]?.target).toBeNull();
    const n = await structure(a.id);
    expect((await add(a.id, n.version, p.pageId, "page")).status).toBe(200);
    await pool.query("UPDATE pages SET archived_at=now() WHERE id=$1", [p.pageId]);
    expect((await structure(a.id)).links.find((l) => l.kind === "page")?.target).toBeNull();
    await pool.query("DELETE FROM pages WHERE id=$1", [p.pageId]);
    expect((await structure(a.id)).links.find((l) => l.kind === "page")?.target).toBeNull();
  } finally {
    await dropScratchProject(p.projectId, pool);
    await dropScratchProject(other.projectId, pool);
  }
});
test("current edit permission applies to replay; conflict changes no audit/version/outbox", async () => {
  const p = await setup();
  try {
    const a = await task(p.projectId),
      b = await task(p.projectId);
    const input = command({ action: "add", kind: "blocks", targetId: b.id }, a.version);
    expect((await request(`/api/v1/tasks/${a.id}/links`, bob, "POST", input)).status).toBe(200);
    await pool.query(
      "UPDATE project_members SET denied=ARRAY['edit_fields'] WHERE project_id=$1 AND user_id=$2",
      [p.projectId, FIXTURES.bob],
    );
    expect((await request(`/api/v1/tasks/${a.id}/links`, bob, "POST", input)).status).toBe(403);
    const before = await pool.query(
      "SELECT version,(SELECT count(*)::int FROM audit_events WHERE aggregate_id=$1) AS n FROM tasks WHERE id=$1",
      [a.id],
    );
    expect((await add(a.id, a.version, p.pageId, "page")).status).toBe(409);
    const after = await pool.query(
      "SELECT version,(SELECT count(*)::int FROM audit_events WHERE aggregate_id=$1) AS n FROM tasks WHERE id=$1",
      [a.id],
    );
    expect(after.rows).toEqual(before.rows);
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
test("new projects have default attribute stickers, sprint intervals stay typed and immutable IDs survive", async () => {
  const res = await request("/api/v1/projects", jwt, "POST", command({ name: "Defaults " + randomUUID() }));
  expect(res.status).toBe(201);
  const p = (await res.json()) as { id: string };
  try {
    const f = z
      .array(FieldDefinitionSchema)
      .parse(await (await request(`/api/v1/projects/${p.id}/fields`, jwt)).json());
    expect(f.map((x) => x.name)).toEqual(["Сложность", "Спринт"]);
    const sprint = f.find((x) => x.type === "sprint")!;
    const url = `/api/v1/projects/${p.id}/fields/${sprint.id}`;
    const options = [{ label: "Итерация 1", color: "blue", startDate: "2026-10-09", endDate: "2026-10-22" }];
    const u = await request(url, jwt, "PATCH", command({ options }, sprint.version));
    expect(u.status).toBe(200);
    const next = FieldDefinitionSchema.parse(await u.json());
    const a = await task(p.id);
    expect(
      (
        await request(
          `/api/v1/tasks/${a.id}`,
          jwt,
          "PATCH",
          command({ fields: { [sprint.id]: next.options[0]!.id } }, a.version),
        )
      ).status,
    ).toBe(200);
    const bad = await request(
      url,
      jwt,
      "PATCH",
      command({ options: [{ ...next.options[0], startDate: "2026-99-01" }] }, next.version),
    );
    expect(bad.status).toBe(400);
    const reverse = await request(
      url,
      jwt,
      "PATCH",
      command({ options: [{ ...next.options[0], startDate: "2026-10-23" }] }, next.version),
    );
    expect(reverse.status).toBe(400);
    await pool.query("SELECT initialize_task_stickers($1,$2,$3)", [
      FIXTURES.organization,
      p.id,
      FIXTURES.alice,
    ]);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM task_field_definitions WHERE project_id=$1", [p.id]))
        .rows[0]?.n,
    ).toBe(2);
  } finally {
    await dropScratchProject(p.id, pool);
  }
});

test("page targets support paging and single-character titles past the first hundred", async () => {
  const p = await setup();
  try {
    await pool.query(
      `INSERT INTO pages(id,organization_id,project_id,title,position)
       SELECT gen_random_uuid(),$1,$2,CASE WHEN n=101 THEN 'Я' ELSE 'А' END,n FROM generate_series(1,101) n`,
      [FIXTURES.organization, p.projectId],
    );
    const path = "/api/v1/projects/" + p.projectId + "/pages";
    const first = (await (await request(path, jwt)).json()) as { id: string; title: string }[];
    expect(first).toHaveLength(100);
    const next = (await (await request(path + "?cursor=" + first[99]!.id, jwt)).json()) as {
      id: string;
      title: string;
    }[];
    expect(next).toHaveLength(2);
    const filtered = (await (await request(path + "?q=" + encodeURIComponent("я"), jwt)).json()) as {
      id: string;
      title: string;
    }[];
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.title).toBe("Я");
    expect(new Set([...first, ...next].map((row) => row.id)).size).toBe(102);
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
