import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { Pool } from "pg";
import { PageReferencesSchema, TaskCardSchema } from "@polka/contracts";
import { command, dropScratchProject, FIXTURES, request, scratchProject, token } from "../../helpers.js";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
afterAll(() => pool.end());

test("a check task and its record link commit and replay together; private records cannot be linked", async () => {
  const jwt = await token();
  const project = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool);
  const privateProject = await scratchProject([[FIXTURES.bob, "manager"]], undefined, pool);
  try {
    const payload = {
      projectId: project.projectId,
      sourcePageId: project.pageId,
      title: "Проверка " + randomUUID(),
      dueDate: "2027-08-31",
      assigneeIds: [FIXTURES.alice],
    };
    const create = command(payload);
    const sent = await request("/api/v1/tasks", jwt, "POST", create);
    expect(sent.status).toBe(201);
    const task = TaskCardSchema.parse(await sent.json());
    const replay = await request("/api/v1/tasks", jwt, "POST", create);
    expect(TaskCardSchema.parse(await replay.json())).toEqual(task);
    const links = async (withStatus: boolean) =>
      PageReferencesSchema.parse(
        await (
          await request(
            `/api/v1/pages/${project.pageId}/links${withStatus ? "?includeTaskStatus=true" : ""}`,
            jwt,
          )
        ).json(),
      ).backlinks;
    expect(await links(true)).toContainEqual({
      id: task.id,
      key: task.key,
      title: task.title,
      type: "task",
      status: "todo",
    });
    expect(await links(false)).toContainEqual({
      id: task.id,
      key: task.key,
      title: task.title,
      type: "task",
    });
    expect(
      (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ ...payload, sourcePageId: privateProject.pageId }),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await pool.query("SELECT id FROM tasks WHERE project_id=$1 AND title=$2", [
          project.projectId,
          payload.title,
        ])
      ).rowCount,
    ).toBe(1);
  } finally {
    await dropScratchProject(project.projectId, pool);
    await dropScratchProject(privateProject.projectId, pool);
  }
});
