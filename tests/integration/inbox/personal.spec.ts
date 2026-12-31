import { test, expect, afterAll } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { MyWorkPageSchema, TaskQueryPageSchema, TaskCardSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
afterAll(() => db.end());
test("my work queries current readable scopes before count and cursor; due days stay calendar dates", async () => {
  const a = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
      ],
      undefined,
      db,
    ),
    b = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    secret = await scratchProject([[FIXTURES.bob, "manager"]], undefined, db);
  const jwt = await token(),
    bob = await token("bob");
  const make = async (p: string, who = jwt) =>
    TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          who,
          "POST",
          command({
            projectId: p,
            title: "Личная " + randomUUID(),
            dueDate: "2099-12-25",
            assigneeIds: who === jwt ? [FIXTURES.alice] : [FIXTURES.bob],
          }),
        )
      ).json(),
    );
  try {
    const one = await make(a.projectId),
      two = await make(b.projectId),
      hidden = await make(secret.projectId, bob);
    const read = async () =>
      TaskQueryPageSchema.parse(
        await (await request("/api/v1/me/work", jwt, "POST", { mode: "today", today: "2099-12-25" })).json(),
      );
    const readColumns = async () =>
      MyWorkPageSchema.parse(
        await (
          await request("/api/v1/me/work?includeColumns=true", jwt, "POST", {
            mode: "today",
            today: "2099-12-25",
          })
        ).json(),
      );
    const work = await read();
    expect(work).not.toHaveProperty("columnNames");
    expect((await readColumns()).columnNames).toEqual({ [one.columnId!]: "Идеи", [two.columnId!]: "Идеи" });
    expect(work.total).toBe(2);
    expect(new Set(work.tasks.map((t) => t.id))).toEqual(new Set([one.id, two.id]));
    expect(JSON.stringify(work)).not.toContain(hidden.title);
    expect(work.tasks.every((t) => t.dueDate === "2099-12-25")).toBe(true);
    await db.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      b.projectId,
      FIXTURES.alice,
    ]);
    const reduced = await read();
    expect((await readColumns()).columnNames).toEqual({ [one.columnId!]: "Идеи" });
    expect(reduced.total).toBe(1);
    expect(reduced.tasks.map((t) => t.id)).toEqual([one.id]);
    await request(`/api/v1/tasks/${one.id}`, jwt, "PATCH", command({ status: "done" }, one.version));
    expect((await read()).total).toBe(0);
    const include = TaskQueryPageSchema.parse(
      await (
        await request("/api/v1/me/work", jwt, "POST", {
          mode: "today",
          today: "2099-12-25",
          includeDone: true,
        })
      ).json(),
    );
    expect(include.tasks.map((t) => t.id)).toEqual([one.id]);
  } finally {
    for (const p of [a, b, secret]) await dropScratchProject(p.projectId, db);
  }
});
test("favorites/recent resolve fresh source metadata; revoked targets disappear and personal removal is replayable", async () => {
  const p = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
      ],
      undefined,
      db,
    ),
    jwt = await token(),
    bob = await token("bob");
  try {
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: p.projectId, title: "Избранная " + randomUUID() }),
        )
      ).json(),
    );
    const favorite = command({ kind: "task", id: task.id, action: "favorite" });
    const set = (cmd: object) => request("/api/v1/me/personal", jwt, "POST", cmd);
    expect((await set(favorite)).status).toBe(200);
    expect((await set(favorite)).status).toBe(200);
    await set(command({ kind: "task", id: task.id, action: "recent" }));
    await set(command({ kind: "project", id: p.projectId, action: "favorite" }));
    await set(command({ kind: "page", id: p.pageId, action: "favorite" }));
    const own = await (await request("/api/v1/me/personal", jwt)).json();
    expect(own.filter((i: { id: string }) => i.id === task.id)).toHaveLength(1);
    expect(own.find((i: { id: string }) => i.id === task.id).favorite).toBe(true);
    expect(
      (await (await request("/api/v1/me/personal", bob)).json()).some(
        (i: { id: string }) => i.id === task.id,
      ),
    ).toBe(false);
    await request(
      `/api/v1/tasks/${task.id}`,
      jwt,
      "PATCH",
      command({ title: "Свежий заголовок" }, task.version),
    );
    const fresh = await (await request("/api/v1/me/personal", jwt)).json();
    expect(fresh.find((i: { id: string }) => i.id === task.id).title).toBe("Свежий заголовок");
    await db.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      p.projectId,
      FIXTURES.alice,
    ]);
    const removed = await (await request("/api/v1/me/personal", jwt)).json();
    expect(removed.some((i: { projectId: string }) => i.projectId === p.projectId)).toBe(false);
    expect((await set(favorite)).status).toBe(404);
    const unfavorite = command({ kind: "task", id: task.id, action: "unfavorite" });
    expect((await set(unfavorite)).status).toBe(200);
    expect((await set(unfavorite)).status).toBe(200);
  } finally {
    await dropScratchProject(p.projectId, db);
  }
});
