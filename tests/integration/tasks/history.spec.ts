import { beforeAll, afterAll, test, expect } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import {
  TaskCardSchema,
  TaskLifecycleResultSchema,
  TaskHistoryPageSchema,
  TaskLinksSchema,
} from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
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
async function create(projectId: string, parentId?: string) {
  const r = await request(
    "/api/v1/tasks",
    jwt,
    "POST",
    command({ projectId, title: "F013 " + randomUUID(), ...(parentId ? { parentId } : {}) }),
  );
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
const life = (id: string, version: number, action: string, who = jwt) =>
  request(`/api/v1/tasks/${id}/lifecycle`, who, "POST", command({ action }, version));
async function card(id: string) {
  const r = await request(`/api/v1/tasks/${id}`, jwt);
  expect(r.status).toBe(200);
  return TaskCardSchema.parse(await r.json());
}
test("archive cascades, restore keeps task ID/key/content/checklist/links, trash hides direct reads", async () => {
  const p = await setup();
  try {
    let root = await create(p.projectId);
    const child = await create(p.projectId, root.id),
      source = await create(p.projectId);
    const description = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Сохранить при восстановлении" }] }],
    };
    root = TaskCardSchema.parse(
      await (
        await request(`/api/v1/tasks/${root.id}`, jwt, "PATCH", command({ description }, root.version))
      ).json(),
    );
    expect(
      (
        await request(
          `/api/v1/tasks/${root.id}/checklist`,
          jwt,
          "POST",
          command({ action: "add", text: "Сохранённый пункт" }, root.version),
        )
      ).status,
    ).toBe(200);
    root = await card(root.id);
    expect(
      (
        await request(
          `/api/v1/tasks/${source.id}/links`,
          jwt,
          "POST",
          command({ action: "add", kind: "related", targetId: child.id }, source.version),
        )
      ).status,
    ).toBe(200);
    const a = await life(root.id, root.version, "archive");
    expect(a.status).toBe(200);
    const archived = TaskLifecycleResultSchema.parse(await a.json());
    expect(archived.affected).toBe(2);
    expect((await card(child.id)).archived).toBe(true);
    const links = TaskLinksSchema.parse(
      await (await request(`/api/v1/tasks/${source.id}/links`, jwt)).json(),
    );
    expect(links.links[0]?.target).toBeNull();
    expect(
      (
        await request(
          `/api/v1/tasks/${root.id}`,
          jwt,
          "PATCH",
          command({ title: "Forbidden" }, archived.version),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await request(
          `/api/v1/tasks/${root.id}/checklist`,
          jwt,
          "POST",
          command({ action: "add", text: "Forbidden" }, archived.version),
        )
      ).status,
    ).toBe(409);
    const restored = await life(root.id, archived.version, "restore");
    expect(restored.status).toBe(200);
    const got = await card(root.id);
    expect(got.id).toBe(root.id);
    expect(got.key).toBe(root.key);
    expect(got.description).toEqual(description);
    expect(got.checklistProgress?.total).toBe(1);
    expect((await card(child.id)).parentId).toBe(root.id);
    expect((await card(child.id)).archived).toBe(false);
    const deleted = TaskLifecycleResultSchema.parse(await (await life(root.id, got.version, "trash")).json());
    expect(deleted.affected).toBe(2);
    expect((await request(`/api/v1/tasks/${root.id}`, jwt)).status).toBe(404);
    const trash = await request(`/api/v1/projects/${p.projectId}/task-recovery?state=deleted`, jwt);
    expect(trash.status).toBe(200);
    expect((await trash.json()) as unknown[]).toHaveLength(2);
    expect((await life(root.id, deleted.version, "restore")).status).toBe(200);
    expect((await card(root.id)).description).toEqual(description);
    const visible = TaskLinksSchema.parse(
      await (await request(`/api/v1/tasks/${source.id}/links`, jwt)).json(),
    );
    expect(visible.links[0]?.target?.id).toBe(child.id);
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
test("group restore preserves independent archive/trash and restoring trash keeps a previous archive", async () => {
  const p = await setup();
  try {
    const root = await create(p.projectId),
      a = await create(p.projectId, root.id),
      b = await create(p.projectId, root.id);
    expect((await life(a.id, a.version, "archive")).status).toBe(200);
    expect((await life(b.id, b.version, "trash")).status).toBe(200);
    const x = TaskLifecycleResultSchema.parse(await (await life(root.id, root.version, "archive")).json());
    expect(x.affected).toBe(1);
    expect((await life(root.id, x.version, "restore")).status).toBe(200);
    expect((await card(a.id)).archived).toBe(true);
    expect((await request(`/api/v1/tasks/${b.id}`, jwt)).status).toBe(404);
    const archived = await card(a.id);
    const y = TaskLifecycleResultSchema.parse(await (await life(a.id, archived.version, "trash")).json());
    const restored = TaskLifecycleResultSchema.parse(await (await life(a.id, y.version, "restore")).json());
    expect(restored.state).toBe("archived");
    expect((await card(a.id)).archived).toBe(true);
    expect((await life(a.id, restored.version, "restore")).status).toBe(200);
    expect((await card(a.id)).archived).toBe(false);
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
test("restore under a closed parent fails atomically; parent outside group must be restored first", async () => {
  const p = await setup();
  try {
    const root = await create(p.projectId),
      child = await create(p.projectId, root.id);
    const a = TaskLifecycleResultSchema.parse(await (await life(root.id, root.version, "archive")).json());
    const c = await card(child.id);
    expect((await life(child.id, c.version, "restore")).status).toBe(409);
    expect((await life(root.id, a.version, "restore")).status).toBe(200);
    const childActive = await card(child.id);
    expect((await life(child.id, childActive.version, "archive")).status).toBe(200);
    const current = await card(root.id);
    expect(
      (await request(`/api/v1/tasks/${root.id}`, jwt, "PATCH", command({ status: "done" }, current.version)))
        .status,
    ).toBe(200);
    const archivedChild = await card(child.id);
    const before = await pool.query(
      "SELECT version,(SELECT count(*)::int FROM audit_events WHERE aggregate_id=$1) AS n FROM tasks WHERE id=$1",
      [child.id],
    );
    expect((await life(child.id, archivedChild.version, "restore")).status).toBe(409);
    expect(
      (
        await pool.query(
          "SELECT version,(SELECT count(*)::int FROM audit_events WHERE aggregate_id=$1) AS n FROM tasks WHERE id=$1",
          [child.id],
        )
      ).rows,
    ).toEqual(before.rows);
    expect((await card(child.id)).archived).toBe(true);
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
test("current permissions, replay, concurrent version conflict and actor/before-after history", async () => {
  const p = await setup();
  try {
    const root = await create(p.projectId);
    let current = root;
    const edited = await request(
      `/api/v1/tasks/${root.id}`,
      jwt,
      "PATCH",
      command({ title: "После изменения" }, root.version),
    );
    expect(edited.status).toBe(200);
    current = TaskCardSchema.parse(await edited.json());
    const h = TaskHistoryPageSchema.parse(
      await (await request(`/api/v1/tasks/${root.id}/history`, jwt)).json(),
    );
    expect(h.entries[0]?.actor).toBe("Алиса");
    expect(h.entries[0]?.changes).toContainEqual({
      field: "Название",
      before: root.title,
      after: "После изменения",
    });
    for (const [language, field] of [
      ["en", "Title"],
      ["zh-CN", "标题"],
    ] as const) {
      const localized = TaskHistoryPageSchema.parse(
        await (await request(`/api/v1/tasks/${root.id}/history?language=${language}`, jwt)).json(),
      );
      expect(localized.entries.map((entry) => entry.id)).toEqual(h.entries.map((entry) => entry.id));
      expect(localized.entries[0]?.actor).toBe("Алиса");
      expect(localized.entries[0]?.changes).toContainEqual({
        field,
        before: root.title,
        after: "После изменения",
      });
    }
    expect((await request(`/api/v1/tasks/${root.id}/history?language=auto`, jwt)).status).toBe(400);
    const input = command({ action: "archive" }, current.version);
    const r = await request(`/api/v1/tasks/${root.id}/lifecycle`, bob, "POST", input);
    expect(r.status).toBe(200);
    const saved = await r.json();
    expect(await (await request(`/api/v1/tasks/${root.id}/lifecycle`, bob, "POST", input)).json()).toEqual(
      saved,
    );
    await pool.query(
      "UPDATE project_members SET denied=ARRAY['manage_structure'] WHERE project_id=$1 AND user_id=$2",
      [p.projectId, FIXTURES.bob],
    );
    expect((await request(`/api/v1/tasks/${root.id}/lifecycle`, bob, "POST", input)).status).toBe(403);
    current = await card(root.id);
    const concurrent = await Promise.all([
      life(root.id, current.version, "restore"),
      life(root.id, current.version, "restore"),
    ]);
    expect(concurrent.map((r) => r.status).sort()).toEqual([200, 409]);
    const other = await token("eve");
    expect((await request(`/api/v1/tasks/${root.id}/history`, other)).status).toBe(404);
    expect((await request(`/api/v1/tasks/${root.id}/history?language=zh-CN`, other)).status).toBe(404);
    expect((await request(`/api/v1/projects/${p.projectId}/task-recovery?state=deleted`, other)).status).toBe(
      404,
    );
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
test("history pagination is stable at tied timestamps; relationship history contains no hidden target metadata", async () => {
  const p = await setup(),
    other = await setup();
  try {
    const root = await create(p.projectId),
      target = await create(other.projectId);
    expect(
      (
        await request(
          `/api/v1/tasks/${root.id}/links`,
          jwt,
          "POST",
          command({ action: "add", kind: "related", targetId: target.id }, root.version),
        )
      ).status,
    ).toBe(200);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      other.projectId,
      FIXTURES.alice,
    ]);
    const history = TaskHistoryPageSchema.parse(
      await (await request(`/api/v1/tasks/${root.id}/history`, jwt)).json(),
    );
    expect(JSON.stringify(history)).not.toContain(target.id);
    expect(JSON.stringify(history)).not.toContain(target.title);
    await pool.query(
      "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,after_data,created_at) SELECT gen_random_uuid(),$1,$2,$3,'task.updated',$4,'{}',now() FROM generate_series(1,52)",
      [FIXTURES.organization, p.projectId, FIXTURES.alice, root.id],
    );
    const first = TaskHistoryPageSchema.parse(
      await (await request(`/api/v1/tasks/${root.id}/history`, jwt)).json(),
    );
    expect(first.entries).toHaveLength(50);
    expect(first.nextCursor).not.toBeNull();
    const second = TaskHistoryPageSchema.parse(
      await (await request(`/api/v1/tasks/${root.id}/history?cursor=${first.nextCursor}`, jwt)).json(),
    );
    expect(second.entries).toHaveLength(4);
    expect(second.entries.every((e) => !first.entries.some((x) => x.id === e.id))).toBe(true);
    expect((await request(`/api/v1/tasks/${root.id}/history?cursor=${randomUUID()}`, jwt)).status).toBe(404);
  } finally {
    await dropScratchProject(p.projectId, pool);
    await dropScratchProject(other.projectId, pool);
  }
});

test("recovery continues beyond the first 100 rows with tied timestamps", async () => {
  const p = await setup();
  try {
    await pool.query(
      `INSERT INTO tasks(id,organization_id,project_id,title,created_by,archived_at,archive_group)
       SELECT gen_random_uuid(),$1,$2,'Архивная '||n,$3,now(),gen_random_uuid() FROM generate_series(1,104) n`,
      [FIXTURES.organization, p.projectId, FIXTURES.alice],
    );
    const path = "/api/v1/projects/" + p.projectId + "/task-recovery?state=archived";
    const first = (await (await request(path, jwt)).json()) as { id: string }[];
    expect(first).toHaveLength(100);
    const next = (await (await request(path + "&cursor=" + first[99]!.id, jwt)).json()) as { id: string }[];
    expect(next).toHaveLength(4);
    expect(new Set([...first, ...next].map((row) => row.id)).size).toBe(104);
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
