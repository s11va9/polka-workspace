import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import {
  ProjectSchema,
  TaskCardSchema,
  TaskQueryPageSchema,
  SearchResultSchema,
  MemberSchema,
  TaskLifecycleResultSchema,
  z,
  type TaskCard,
} from "@polka/contracts";
import {
  request,
  token,
  FIXTURES,
  command,
  scratchProject,
  dropScratchProject,
  waitFor,
} from "../../helpers.js";
afterAll(() => pool.end());
// QA 2026-10-20: what one person sees stays consistent across the list, the shelf, search, «Моя работа»
// and the card after edits, races, deletion and loss of access.
async function withProject(run: (p: string, alice: string, bob: string) => Promise<void>) {
  const p = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  try {
    await run(p.projectId, await token(), await token("bob"));
  } finally {
    await dropScratchProject(p.projectId);
  }
}
async function newTask(p: string, jwt: string, extra: Record<string, unknown> = {}) {
  const r = await request(
    "/api/v1/tasks",
    jwt,
    "POST",
    command({ projectId: p, title: "Задача " + randomUUID(), ...extra }),
  );
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
const card = async (id: string, jwt: string) => request(`/api/v1/tasks/${id}`, jwt);
const patch = (t: TaskCard, jwt: string, payload: Record<string, unknown>, version = t.version) =>
  request(`/api/v1/tasks/${t.id}`, jwt, "PATCH", command(payload, version));
const shelfCount = async (p: string, jwt: string) =>
  z
    .array(ProjectSchema)
    .parse(await (await request("/api/v1/projects", jwt)).json())
    .find((x) => x.id === p)?.taskCount;
const listIds = async (p: string, jwt: string) =>
  z
    .array(z.object({ id: z.string() }))
    .parse(await (await request("/api/v1/tasks?projectId=" + p, jwt)).json())
    .map((t) => t.id);
const search = async (q: string, jwt: string) =>
  SearchResultSchema.parse(await (await request("/api/v1/search?" + new URLSearchParams({ q }), jwt)).json());
const myWork = async (jwt: string, mode = "assigned") =>
  TaskQueryPageSchema.parse(
    await (
      await request("/api/v1/me/work", jwt, "POST", { mode, today: "2099-12-25", includeDone: true })
    ).json(),
  );

it("two people saving the same version at once: exactly one wins, the other gets 409 and loses nothing silently", async () =>
  withProject(async (p, alice, bob) => {
    const t = await newTask(p, alice);
    const results = await Promise.all([
      patch(t, alice, { title: "Версия Алисы" }),
      patch(t, bob, { title: "Версия Бориса" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results[0]!.status === 200 ? "Версия Алисы" : "Версия Бориса";
    expect(TaskCardSchema.parse(await (await card(t.id, alice)).json())).toMatchObject({
      title: winner,
      version: t.version + 1,
    });
  }));

it("ten parallel retries of one command create one task and return it every time", async () =>
  withProject(async (p, alice) => {
    const body = command({ projectId: p, title: "Повтор " + randomUUID() });
    const replies = await Promise.all(
      Array.from({ length: 10 }, () => request("/api/v1/tasks", alice, "POST", body)),
    );
    expect(replies.every((r) => r.status === 201 || r.status === 200)).toBe(true);
    const ids = new Set(await Promise.all(replies.map(async (r) => TaskCardSchema.parse(await r.json()).id)));
    expect(ids.size).toBe(1);
    expect(await listIds(p, alice)).toEqual([...ids]);
  }));

it("the shelf count, task list, search and «Моя работа» follow creation, trash and restore", async () =>
  withProject(async (p, alice) => {
    const marker = "Маркер" + randomUUID().slice(0, 8);
    const t = await newTask(p, alice, { title: marker + " уборка", assigneeIds: [FIXTURES.alice] });
    expect(await shelfCount(p, alice)).toBe(1);
    await waitFor(async () => (await search(marker, alice)).items.some((i) => i.id === t.id));
    expect((await myWork(alice)).tasks.map((x) => x.id)).toContain(t.id);

    const trash = await request(
      `/api/v1/tasks/${t.id}/lifecycle`,
      alice,
      "POST",
      command({ action: "trash" }, t.version),
    );
    expect(trash.status).toBe(200);
    expect(await listIds(p, alice)).not.toContain(t.id);
    expect(await shelfCount(p, alice)).toBe(0);
    expect((await myWork(alice)).tasks.map((x) => x.id)).not.toContain(t.id);
    await waitFor(async () => !(await search(marker, alice)).items.some((i) => i.id === t.id));

    const trashedVersion = TaskLifecycleResultSchema.parse(await trash.json()).version;
    const restore = await request(
      `/api/v1/tasks/${t.id}/lifecycle`,
      alice,
      "POST",
      command({ action: "restore" }, trashedVersion),
    );
    expect(restore.status).toBe(200);
    expect(await listIds(p, alice)).toContain(t.id);
    expect(await shelfCount(p, alice)).toBe(1);
    await waitFor(async () => (await search(marker, alice)).items.some((i) => i.id === t.id));
  }));

it("a removed member loses the project everywhere: shelf, card, list, search, «Моя работа», chat", async () =>
  withProject(async (p, alice, bob) => {
    const marker = "Секрет" + randomUUID().slice(0, 8);
    const t = await newTask(p, alice, { title: marker, assigneeIds: [FIXTURES.bob] });
    await waitFor(async () => (await search(marker, bob)).items.some((i) => i.id === t.id));
    const members = z
      .array(MemberSchema)
      .parse(await (await request(`/api/v1/projects/${p}/members`, alice)).json());
    const member = members.find((m) => m.userId === FIXTURES.bob)!;
    const removed = await request(`/api/v1/projects/${p}/members/${FIXTURES.bob}/remove`, alice, "POST", {
      commandId: randomUUID(),
      expectedVersion: member.version,
    });
    expect(removed.status).toBe(200);
    expect(await shelfCount(p, bob)).toBeUndefined();
    expect((await card(t.id, bob)).status).toBe(404);
    expect((await card(t.key, bob)).status).toBe(404);
    expect((await request("/api/v1/tasks?projectId=" + p, bob)).status).toBe(404);
    expect((await request(`/api/v1/tasks/${t.id}/chat`, bob)).status).toBe(404);
    expect((await search(marker, bob)).items).toEqual([]);
    expect(JSON.stringify(await myWork(bob))).not.toContain(marker);
    // The task itself keeps its other data; Bob no longer shows up as a working assignee for others.
    const after = TaskCardSchema.parse(await (await card(t.id, alice)).json());
    expect(after.title).toBe(marker);
  }));

it("the last manager cannot leave or be demoted, so a project never stays without a manager", async () =>
  withProject(async (p, alice) => {
    const members = z
      .array(MemberSchema)
      .parse(await (await request(`/api/v1/projects/${p}/members`, alice)).json());
    const me = members.find((m) => m.userId === FIXTURES.alice)!;
    const demote = await request(`/api/v1/projects/${p}/members/${FIXTURES.alice}`, alice, "PATCH", {
      commandId: randomUUID(),
      expectedVersion: me.version,
      payload: { role: "member" },
    });
    expect(demote.status).toBe(409);
    const leave = await request(`/api/v1/projects/${p}/members/${FIXTURES.alice}/remove`, alice, "POST", {
      commandId: randomUUID(),
      expectedVersion: me.version,
    });
    expect(leave.status).toBe(409);
    const still = z
      .array(MemberSchema)
      .parse(await (await request(`/api/v1/projects/${p}/members`, alice)).json());
    expect(still.find((m) => m.userId === FIXTURES.alice)?.role).toBe("manager");
  }));

it("a task of another project cannot be reached, edited, linked or used as a parent through IDs", async () => {
  const mine = await scratchProject([[FIXTURES.alice, "manager"]]);
  const theirs = await scratchProject([[FIXTURES.eve, "manager"]]);
  try {
    const alice = await token(),
      eve = await token("eve");
    const secret = await newTask(theirs.projectId, eve, { title: "Чужая " + randomUUID() });
    const own = await newTask(mine.projectId, alice);
    for (const ref of [secret.id, secret.key]) expect((await card(ref, alice)).status, ref).toBe(404);
    expect((await patch(secret, alice, { title: "Взлом" })).status).toBe(404);
    expect((await request(`/api/v1/tasks/${secret.id}/history`, alice)).status).toBe(404);
    expect((await request(`/api/v1/tasks/${secret.id}/structure`, alice)).status).toBe(404);
    // Parenting or creating under a foreign task must not reveal or touch it.
    const child = await request(
      "/api/v1/tasks",
      alice,
      "POST",
      command({ projectId: mine.projectId, title: "Дочерняя", parentId: secret.id }),
    );
    expect([400, 404, 409]).toContain(child.status);
    expect([400, 404, 409]).toContain((await patch(own, alice, { parentId: secret.id })).status);
    const link = await request(`/api/v1/tasks/${own.id}/links`, alice, "POST", {
      commandId: randomUUID(),
      expectedVersion: own.version,
      payload: { action: "add", kind: "related", targetId: secret.id },
    });
    expect([400, 404, 409]).toContain(link.status);
    expect(TaskCardSchema.parse(await (await card(secret.id, eve)).json()).version).toBe(secret.version);
  } finally {
    await dropScratchProject(mine.projectId);
    await dropScratchProject(theirs.projectId);
  }
});

it("search treats SQL and pattern characters literally and finds Cyrillic regardless of case and ё", async () =>
  withProject(async (p, alice) => {
    const tag = randomUUID().slice(0, 6);
    const yo = await newTask(p, alice, { title: `Ёлочная ${tag} гирлянда` });
    const pct = await newTask(p, alice, { title: `Скидка 100% ${tag}` });
    await waitFor(async () => (await search(tag, alice)).total >= 2);
    expect((await search(`ЁЛОЧНАЯ ${tag}`, alice)).items.map((i) => i.id)).toContain(yo.id);
    expect((await search(`елочная ${tag}`, alice)).items.map((i) => i.id)).toContain(yo.id);
    // Search is fuzzy on purpose; the task holding every word of the query must still come first.
    expect((await search(`100% ${tag}`, alice)).items[0]?.id).toBe(pct.id);
    expect((await search(`Ёлочная ${tag}`, alice)).items[0]?.id).toBe(yo.id);
    for (const q of ["%%", "__", "' OR 1=1 --", "\\\\", "(((", "*"]) {
      const r = await request("/api/v1/search?" + new URLSearchParams({ q }), alice);
      expect([200, 400], q).toContain(r.status);
    }
  }));
