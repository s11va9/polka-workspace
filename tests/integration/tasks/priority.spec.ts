import { test, expect, afterAll } from "vitest";
import { Pool } from "pg";
import { TaskQueryPageSchema, TaskCardSchema, type QuerySpec } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
afterAll(() => db.end());
// Owner 2026-10-12: priority can be cleared; new tasks start without one.
test("a task starts without priority, the priority can be cleared, filtered and sorted below every level", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  try {
    const jwt = await token();
    const create = async (title: string, priority?: string) => {
      const r = await request(
        "/api/v1/tasks",
        jwt,
        "POST",
        command({ projectId: p.projectId, title, ...(priority ? { priority } : {}) }),
      );
      expect(r.status).toBe(201);
      return TaskCardSchema.parse(await r.json());
    };
    const plain = await create("Без приоритета");
    expect(plain.priority).toBe("none");
    const urgent = await create("Срочная", "high");
    const medium = await create("Обычная", "medium");
    // Clearing an explicit priority is an ordinary versioned change.
    const cleared = await request(
      `/api/v1/tasks/${medium.id}`,
      jwt,
      "PATCH",
      command({ priority: "none" }, medium.version),
    );
    expect(cleared.status).toBe(200);
    expect(TaskCardSchema.parse(await cleared.json())).toMatchObject({
      priority: "none",
      version: medium.version + 1,
    });
    expect(
      (
        await request(
          `/api/v1/tasks/${urgent.id}`,
          jwt,
          "PATCH",
          command({ priority: "urgent" }, urgent.version),
        )
      ).status,
    ).toBe(400);
    expect(
      (await db.query("UPDATE tasks SET priority='urgent' WHERE id=$1", [urgent.id]).catch((e) => e)).code,
    ).toBe("23514");
    const query = async (spec: QuerySpec) =>
      TaskQueryPageSchema.parse(
        await (await request(`/api/v1/projects/${p.projectId}/task-query`, jwt, "POST", { spec })).json(),
      ).tasks.map((t) => t.title);
    expect(
      await query({
        all: [{ kind: "choice", field: "priority", op: "in", values: ["none"] }],
        any: [],
        sort: { field: "title", direction: "asc" },
      }),
    ).toEqual(["Без приоритета", "Обычная"]);
    const sorted = await query({ all: [], any: [], sort: { field: "priority", direction: "desc" } });
    expect(sorted[0]).toBe("Срочная");
    expect(sorted.slice(1).sort()).toEqual(["Без приоритета", "Обычная"]);
  } finally {
    await dropScratchProject(p.projectId, db);
  }
});
