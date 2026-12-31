import { test, expect, afterAll } from "vitest";
import { pool, transaction } from "@polka/db";
import { lockSession } from "../../../packages/identity-port/src/index.js";
import { CreateProjectSchema, CreateTaskSchema, TaskCardSchema } from "@polka/contracts";
import { authenticate } from "../../../apps/api/src/modules/identity/index.js";
import { createProjectWithin } from "../../../apps/api/src/modules/workspace/index.js";
import { createTaskWithin } from "../../../apps/api/src/modules/tasks/index.js";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
test("public canonical project/task factories share caller transaction, retain identity and roll back a rejected template batch", async () => {
  const jwt = await token(),
    actor = await authenticate(jwt),
    f = await scratchProject([[FIXTURES.alice, "manager"]]);
  let createdId = "",
    rejectedId = "";
  const failedCID = crypto.randomUUID();
  try {
    const foreign = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: f.projectId, title: "Чужой проект родителя" }),
        )
      ).json(),
    );
    const saved = await transaction(async (c) => {
      const p = await createProjectWithin(
        c,
        actor,
        CreateProjectSchema.parse(command({ name: "Factory template" })),
      );
      createdId = p.id;
      const root = await createTaskWithin(
        c,
        actor,
        CreateTaskSchema.parse(command({ projectId: p.id, title: "Новый корень" })),
      );
      const child = await createTaskWithin(
        c,
        actor,
        CreateTaskSchema.parse(command({ projectId: p.id, title: "Новый ребёнок", parentId: root.id })),
      );
      await lockSession(c, actor);
      return { root, child };
    });
    expect(saved.root.id).not.toBe(foreign.id);
    expect(saved.root.key).not.toBe(saved.child.key);
    expect(saved.child.parentId).toBe(saved.root.id);
    expect((await request(`/api/v1/tasks/${saved.child.id}`, jwt)).status).toBe(200);
    await expect(
      transaction(async (c) => {
        const p = await createProjectWithin(
          c,
          actor,
          CreateProjectSchema.parse({ commandId: failedCID, payload: { name: "Rejected factory template" } }),
        );
        rejectedId = p.id;
        await createTaskWithin(
          c,
          actor,
          CreateTaskSchema.parse(command({ projectId: p.id, title: "Первый результат не должен остаться" })),
        );
        await createTaskWithin(
          c,
          actor,
          CreateTaskSchema.parse(
            command({ projectId: p.id, title: "Некорректная ссылка родителя", parentId: foreign.id }),
          ),
        );
      }),
    ).rejects.toMatchObject({ status: 404 });
    for (const table of ["projects", "tasks", "project_members", "audit_events", "outbox_events"]) {
      const column =
        table === "projects"
          ? "id"
          : table === "audit_events" || table === "outbox_events"
            ? "scope_id"
            : "project_id";
      expect(
        (await pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${column}=$1`, [rejectedId])).rows[0]
          .n,
      ).toBe(0);
    }
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM idempotency_records WHERE actor_id=$1 AND command_type='project.create' AND command_id=$2",
          [actor.id, failedCID],
        )
      ).rows[0].n,
    ).toBe(0);
  } finally {
    if (createdId) await dropScratchProject(createdId);
    await dropScratchProject(f.projectId);
  }
});
