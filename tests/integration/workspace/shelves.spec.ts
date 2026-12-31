import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { BoardSnapshotSchema, BoardSchema, MemberSchema, ProjectSchema, z } from "@polka/contracts";
import { request, token, FIXTURES, withGlobalRole, command, dropScratchProject } from "../../helpers.js";
import { scratchAccount } from "../../keycloak-admin.js";
afterAll(() => pool.end());
// F-006: a new employee sees an empty shelf, creates a project and becomes its manager at once;
// nobody else sees it; there is no company overview.
const shelf = async (jwt: string) =>
  z.array(ProjectSchema).parse(await (await request("/api/v1/projects", jwt)).json());
it.each([
  [
    "en",
    "Main",
    ["Ideas", "In progress", "In review", "Done"],
    "Complexity",
    ["Easy", "Medium", "Hard"],
    "Sprint",
  ],
  ["zh-CN", "主看板", ["想法", "进行中", "审核中", "已完成"], "复杂度", ["简单", "中等", "复杂"], "迭代"],
] as const)(
  "initializes shared project content in %s without renaming it on replay",
  async (initialLanguage, boardName, columns, complexity, options, sprint) => {
    const jwt = await token();
    const name = "Идеи · " + randomUUID();
    const body = command({ name, initialLanguage });
    const response = await request("/api/v1/projects", jwt, "POST", body);
    expect(response.status).toBe(201);
    const project = ProjectSchema.parse(await response.json());
    try {
      expect(project.name).toBe(name);
      const url = "/api/v1/projects/" + project.id;
      const list = z.array(BoardSchema).parse(await (await request(url + "/boards", jwt)).json());
      expect(list).toHaveLength(1);
      expect(list[0]!.name).toBe(boardName);
      const readBoard = async (id: string) =>
        BoardSnapshotSchema.parse(await (await request("/api/v1/boards/" + id, jwt)).json());
      const initial = await readBoard(list[0]!.id);
      expect(initial.columns.map((c) => c.name)).toEqual(columns);
      expect(initial.columns.map((c) => c.state)).toEqual(["todo", "doing", "doing", "done"]);
      const fields = await pool.query(
        "SELECT name,options FROM task_field_definitions WHERE project_id=$1 ORDER BY position",
        [project.id],
      );
      expect(fields.rows.map((row) => row.name)).toEqual([complexity, sprint]);
      expect(fields.rows[0].options.map((o: { label: string }) => o.label)).toEqual(options);
      expect(fields.rows[0].options[0]).toMatchObject({
        id: expect.any(String),
        color: "green",
        archived: false,
      });
      const extra = await request(
        url + "/board-commands",
        jwt,
        "POST",
        command({ action: "createBoard", name: "Идеи", initialLanguage }),
      );
      expect(extra.status).toBe(200);
      const added = await readBoard((await extra.json()).boardId);
      expect(added.board.name).toBe("Идеи");
      expect(added.columns.map((c) => c.name)).toEqual(columns);
      const replay = await request("/api/v1/projects", jwt, "POST", body);
      expect(ProjectSchema.parse(await replay.json()).id).toBe(project.id);
      expect(
        (
          await request("/api/v1/projects", jwt, "POST", {
            ...body,
            payload: { name, initialLanguage: "ru" },
          })
        ).status,
      ).toBe(409);
      expect((await readBoard(list[0]!.id)).columns).toEqual(initial.columns);
    } finally {
      await dropScratchProject(project.id);
    }
  },
);
it("starts with an empty shelf and makes the creator the only manager of a new project", async () => {
  const account = await scratchAccount();
  let projectId = "";
  try {
    expect(await shelf(account.token)).toEqual([]);
    const name = "Проект " + randomUUID();
    const body = command({ name: "  " + name + "  " });
    const created = await request("/api/v1/projects", account.token, "POST", body);
    expect(created.status).toBe(201);
    const project = ProjectSchema.parse(await created.json());
    projectId = project.id;
    expect(project).toMatchObject({ name, role: "manager", taskCount: 0, archived: false, version: 1 });
    expect(project.capabilities).toContain("manage_members");
    // A retried command returns the same project; reusing its ID for other input is a conflict.
    expect(
      ProjectSchema.parse(await (await request("/api/v1/projects", account.token, "POST", body)).json()).id,
    ).toBe(project.id);
    expect(
      (await request("/api/v1/projects", account.token, "POST", { ...body, payload: { name: "Другой" } }))
        .status,
    ).toBe(409);
    expect((await shelf(account.token)).map((p) => p.id)).toEqual([project.id]);
    const team = z
      .array(MemberSchema)
      .parse(await (await request(`/api/v1/projects/${project.id}/members`, account.token)).json());
    expect(team.map((m) => [m.userId, m.role])).toEqual([[account.id, "manager"]]);
    // Another employee, an administrator included, does not see it anywhere.
    await withGlobalRole(FIXTURES.eve, "admin", async () => {
      const eve = await token("eve");
      expect((await shelf(eve)).map((p) => p.id)).not.toContain(project.id);
      expect((await request("/api/v1/tasks?projectId=" + project.id, eve)).status).toBe(404);
    });
    const journal = await pool.query("SELECT actor_id,action FROM audit_log WHERE object_id=$1", [
      project.id,
    ]);
    expect(journal.rows).toEqual([{ actor_id: account.id, action: "project.created" }]);
    const event = await pool.query(
      "SELECT event->>'eventType' AS type FROM outbox_events WHERE scope_id=$1",
      [project.id],
    );
    expect(event.rows).toEqual([{ type: "project.created" }]);
  } finally {
    if (projectId) await dropScratchProject(projectId);
    await account.remove();
  }
});
it("archives and restores a project, read-only meanwhile, and only its manager may do it", async () => {
  const account = await scratchAccount();
  let projectId = "";
  try {
    const project = ProjectSchema.parse(
      await (
        await request("/api/v1/projects", account.token, "POST", command({ name: "Архив " + randomUUID() }))
      ).json(),
    );
    projectId = project.id;
    await pool.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'member')", [
      project.id,
      FIXTURES.bob,
    ]);
    const bob = await token("bob");
    expect(
      (await request("/api/v1/projects/" + project.id, bob, "PATCH", command({ name: "Чужое" }, 1))).status,
    ).toBe(403);
    const archived = await request(
      "/api/v1/projects/" + project.id,
      account.token,
      "PATCH",
      command({ archived: true }, 1),
    );
    expect(archived.status).toBe(200);
    expect(ProjectSchema.parse(await archived.json()).capabilities).toEqual(["read", "administer"]);
    const task = command({ projectId: project.id, title: "В архиве" });
    expect((await request("/api/v1/tasks", account.token, "POST", task)).status).toBe(403);
    expect(
      (await request("/api/v1/projects/" + project.id, account.token, "PATCH", command({ name: "Новое" }, 2)))
        .status,
    ).toBe(409);
    expect((await shelf(bob)).find((p) => p.id === project.id)?.archived).toBe(true);
    const restored = await request(
      "/api/v1/projects/" + project.id,
      account.token,
      "PATCH",
      command({ archived: false }, 2),
    );
    expect(restored.status).toBe(200);
    expect(
      (
        await request(
          "/api/v1/tasks",
          account.token,
          "POST",
          command({ projectId: project.id, title: "Снова" }),
        )
      ).status,
    ).toBe(201);
    const journal = await pool.query("SELECT action FROM audit_log WHERE object_id=$1 ORDER BY occurred_at", [
      project.id,
    ]);
    expect(journal.rows.map((r) => r.action)).toEqual([
      "project.created",
      "project.archived",
      "project.restored",
    ]);
  } finally {
    if (projectId) await dropScratchProject(projectId);
    await account.remove();
  }
});
it("does not let an external account start projects", async () => {
  const account = await scratchAccount();
  try {
    await request("/api/v1/me", account.token);
    await pool.query("UPDATE users SET account_type='external' WHERE id=$1", [account.id]);
    expect(
      (await request("/api/v1/projects", account.token, "POST", command({ name: "Внешний" }))).status,
    ).toBe(403);
  } finally {
    await account.remove();
  }
});
it("keeps each person's own shelf order, reversibly, without granting anything", async () => {
  const account = await scratchAccount();
  const ids: string[] = [];
  try {
    for (const name of ["Альфа", "Бета", "Гамма"])
      ids.push(
        ProjectSchema.parse(
          await (
            await request(
              "/api/v1/projects",
              account.token,
              "POST",
              command({ name: name + " " + randomUUID() }),
            )
          ).json(),
        ).id,
      );
    expect((await shelf(account.token)).map((p) => p.id)).toEqual(ids);
    const order = async (projectIds: string[]) =>
      request("/api/v1/shelf/order", account.token, "POST", command({ projectIds }));
    const moved = await order([ids[2]!, ids[0]!]);
    expect(moved.status).toBe(200);
    expect(
      z
        .array(ProjectSchema)
        .parse(await moved.json())
        .map((p) => p.id),
    ).toEqual([ids[2], ids[0], ids[1]]);
    // Another person's order is unaffected; a project one cannot read cannot be placed on the shelf.
    expect((await order([FIXTURES.privateProject])).status).toBe(404);
    expect((await order([ids[0]!, ids[0]!])).status).toBe(400);
    expect((await order([])).status).toBe(200);
    expect((await shelf(account.token)).map((p) => p.id)).toEqual(ids);
  } finally {
    for (const id of ids) await dropScratchProject(id);
    await account.remove();
  }
});
