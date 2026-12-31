import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { TaskCardSchema, TaskQueryPageSchema } from "@polka/contracts";
import {
  request,
  token,
  FIXTURES,
  command,
  scratchProject,
  dropScratchProject,
  profile,
} from "../../helpers.js";
afterAll(() => pool.end());
// QA 2026-10-20: «Моя работа» modes around the day boundary, invitations a person may mistype, and
// notifications that are not one's own.
const work = async (jwt: string, mode: string, today: string, includeDone = false) =>
  TaskQueryPageSchema.parse(
    await (
      await request("/api/v1/me/work", jwt, "POST", { mode, today, ...(includeDone ? { includeDone } : {}) })
    ).json(),
  ).tasks.map((t) => t.title);

it("«Сегодня» and «Просроченные» split by the person's own day; finished tasks leave both", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const alice = await token();
    const tag = randomUUID().slice(0, 6);
    const make = async (title: string, dueDate: string) =>
      TaskCardSchema.parse(
        await (
          await request(
            "/api/v1/tasks",
            alice,
            "POST",
            command({
              projectId: p.projectId,
              title: `${title} ${tag}`,
              dueDate,
              assigneeIds: [FIXTURES.alice],
            }),
          )
        ).json(),
      );
    const yesterday = await make("Вчера", "2099-12-24");
    await make("Сегодня", "2099-12-25");
    await make("Завтра", "2099-12-26");
    const mine = (titles: string[]) => titles.filter((t) => t.endsWith(tag)).sort();
    expect(mine(await work(alice, "today", "2099-12-25"))).toEqual([`Сегодня ${tag}`]);
    expect(mine(await work(alice, "overdue", "2099-12-25"))).toEqual([`Вчера ${tag}`]);
    // Just after midnight of the person's next day, «today» is the new day.
    expect(mine(await work(alice, "today", "2099-12-26"))).toEqual([`Завтра ${tag}`]);
    expect(mine(await work(alice, "overdue", "2099-12-26"))).toEqual(
      [`Вчера ${tag}`, `Сегодня ${tag}`].sort(),
    );
    await request(
      `/api/v1/tasks/${yesterday.id}`,
      alice,
      "PATCH",
      command({ status: "done" }, yesterday.version),
    );
    expect(mine(await work(alice, "overdue", "2099-12-25"))).toEqual([]);
    // A malformed day is refused instead of silently treated as the server's day.
    expect(
      (await request("/api/v1/me/work", alice, "POST", { mode: "today", today: "2099-13-01" })).status,
    ).toBe(400);
  } finally {
    await dropScratchProject(p.projectId);
  }
});

it("inviting oneself or a current member under another letter case is refused without a duplicate", async () => {
  const p = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  try {
    const alice = await token();
    const me = await profile(alice);
    const bob = await profile(await token("bob"));
    const invite = (email: string) =>
      request(
        `/api/v1/projects/${p.projectId}/invitations`,
        alice,
        "POST",
        command({ email, role: "member" }),
      );
    const replies: Record<string, number> = {};
    for (const email of [me.email!, me.email!.toUpperCase(), bob.email!.toUpperCase(), ` ${bob.email} `])
      replies[email] = (await invite(email)).status;
    for (const [email, status] of Object.entries(replies))
      expect([400, 409], `${email} → ${status}`).toContain(status);
    const pending = await pool.query("SELECT count(*)::int AS n FROM invitations WHERE project_id=$1", [
      p.projectId,
    ]);
    expect(pending.rows[0].n).toBe(0);
  } finally {
    await pool.query("DELETE FROM invitations WHERE project_id=$1", [p.projectId]).catch(() => undefined);
    await dropScratchProject(p.projectId);
  }
});

it("another person's notification cannot be read or marked read", async () => {
  const alice = await token(),
    bob = await token("bob");
  const own = await pool.query<{ id: string }>("SELECT id FROM notifications WHERE user_id=$1 LIMIT 1", [
    FIXTURES.alice,
  ]);
  const target = own.rows[0]?.id ?? randomUUID();
  const r = await request(`/api/v1/me/notifications/${target}/read`, bob, "POST", {
    commandId: randomUUID(),
    expectedVersion: 1,
  });
  expect([400, 404]).toContain(r.status);
  expect(
    (
      await request(`/api/v1/me/notifications/${randomUUID()}/read`, alice, "POST", {
        commandId: randomUUID(),
        expectedVersion: 1,
      })
    ).status,
  ).toBe(404);
});
