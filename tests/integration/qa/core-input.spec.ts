import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { ProjectSchema, TaskCardSchema, type TaskCard } from "@polka/contracts";
import { request, token, FIXTURES, command, scratchProject, dropScratchProject } from "../../helpers.js";
afterAll(() => pool.end());
// QA 2026-10-20: what a person can type into project and task forms. Every refused command must leave
// the stored object (and its version) exactly as it was.
const created: string[] = [];
afterAll(async () => {
  for (const id of created) await dropScratchProject(id).catch(() => undefined);
});
async function newProject(jwt: string, name: string) {
  const r = await request("/api/v1/projects", jwt, "POST", command({ name }));
  if (r.status === 201) created.push(ProjectSchema.parse(await r.clone().json()).id);
  return r;
}
async function withProject(run: (p: string, alice: string) => Promise<void>) {
  const p = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  try {
    await run(p.projectId, await token());
  } finally {
    await dropScratchProject(p.projectId);
  }
}
async function newTask(p: string, jwt: string, extra: Record<string, unknown> = {}) {
  return request(
    "/api/v1/tasks",
    jwt,
    "POST",
    command({ projectId: p, title: "Задача " + randomUUID(), ...extra }),
  );
}
async function card(id: string, jwt: string) {
  return TaskCardSchema.parse(await (await request(`/api/v1/tasks/${id}`, jwt)).json());
}
const patch = (t: TaskCard, jwt: string, payload: Record<string, unknown>, version = t.version) =>
  request(`/api/v1/tasks/${t.id}`, jwt, "PATCH", command(payload, version));

it("project name: trimmed, 120 characters and emoji accepted; 121, blank and line breaks refused", async () => {
  const alice = await token();
  const long = "Я".repeat(120);
  const ok = await newProject(alice, "  " + long + "  ");
  expect(ok.status).toBe(201);
  expect(ProjectSchema.parse(await ok.json()).name).toBe(long);
  const emoji = "🚀 Запуск 👩‍💻 ёжик";
  const fancy = await newProject(alice, emoji);
  expect(fancy.status).toBe(201);
  expect(ProjectSchema.parse(await fancy.json()).name).toBe(emoji);
  // Markup is stored as text, never interpreted by the server.
  const markup = '<img src=x onerror="alert(1)">';
  const html = await newProject(alice, markup);
  expect(html.status).toBe(201);
  expect(ProjectSchema.parse(await html.json()).name).toBe(markup);
  for (const name of ["Я".repeat(121), "   ", "", "две\nстроки", "таб\tуляция"])
    expect((await newProject(alice, name)).status, JSON.stringify(name)).toBe(400);
});

it("project rename: stale version conflicts, empty or unknown fields are refused, version unchanged", async () => {
  const alice = await token();
  const project = ProjectSchema.parse(
    await (await newProject(alice, "Переименование " + randomUUID())).json(),
  );
  const rename = (payload: unknown, version = project.version) =>
    request(`/api/v1/projects/${project.id}`, alice, "PATCH", {
      commandId: randomUUID(),
      expectedVersion: version,
      payload,
    });
  expect((await rename({})).status).toBe(400);
  expect((await rename({ color: "red" })).status).toBe(400);
  expect((await rename({ name: "   " })).status).toBe(400);
  const renamed = await rename({ name: "Новое имя" });
  expect(renamed.status).toBe(200);
  expect(ProjectSchema.parse(await renamed.json())).toMatchObject({ name: "Новое имя", version: 2 });
  expect((await rename({ name: "Устаревшее" }, 1)).status).toBe(409);
  const shelf = ProjectSchema.array().parse(await (await request("/api/v1/projects", alice)).json());
  expect(shelf.find((p) => p.id === project.id)).toMatchObject({ name: "Новое имя", version: 2 });
});

it("unknown and malformed project IDs answer 404/400 on project routes, never 500", async () => {
  const alice = await token();
  const unknown = randomUUID();
  for (const path of ["members", "boards", "fields", "views", "pages", "invitations"]) {
    expect((await request(`/api/v1/projects/${unknown}/${path}`, alice)).status, path).toBe(404);
    expect((await request(`/api/v1/projects/not-a-uuid/${path}`, alice)).status, path).toBe(400);
  }
  expect((await request(`/api/v1/tasks?projectId=${unknown}`, alice)).status).toBe(404);
  expect((await request(`/api/v1/tasks?projectId=bad`, alice)).status).toBe(400);
  expect(
    (await request(`/api/v1/projects/${unknown}`, alice, "PATCH", command({ name: "x" }, 1))).status,
  ).toBe(404);
});

it("task title: 200 characters accepted, 201, blank and line breaks refused; refused edits keep the version", async () =>
  withProject(async (p, alice) => {
    const long = "ж".repeat(200);
    const ok = await request(
      "/api/v1/tasks",
      alice,
      "POST",
      command({ projectId: p, title: " " + long + " " }),
    );
    expect(ok.status).toBe(201);
    const t = TaskCardSchema.parse(await ok.json());
    expect(t.title).toBe(long);
    for (const title of ["ж".repeat(201), "  ", "две\nстроки"]) {
      expect((await newTask(p, alice, { title })).status, JSON.stringify(title)).toBe(400);
      expect((await patch(t, alice, { title })).status, JSON.stringify(title)).toBe(400);
    }
    expect((await patch(t, alice, {})).status).toBe(400);
    expect((await patch(t, alice, { estimate: 5 })).status).toBe(400);
    expect(await card(t.id, alice)).toMatchObject({ title: long, version: t.version });
  }));

it("task dates: range bounds, impossible days and start after due are refused, also on partial edits", async () =>
  withProject(async (p, alice) => {
    for (const dueDate of ["2000-01-01", "2199-12-31", "2028-02-29"])
      expect((await newTask(p, alice, { dueDate })).status, dueDate).toBe(201);
    for (const dueDate of [
      "1999-12-31",
      "2200-01-01",
      "2026-02-30",
      "2027-02-29",
      "2026-13-01",
      "20.10.2026",
    ])
      expect((await newTask(p, alice, { dueDate })).status, dueDate).toBe(400);
    expect((await newTask(p, alice, { startDate: "2026-11-02", dueDate: "2026-11-01" })).status).toBe(400);
    // A start without a due date has no range to belong to.
    expect((await newTask(p, alice, { startDate: "2026-11-02" })).status).toBe(400);
    const t = TaskCardSchema.parse(
      await (await newTask(p, alice, { startDate: "2026-11-10", dueDate: "2026-11-20" })).json(),
    );
    // Moving only the due date before the existing start must be refused, not silently stored.
    expect((await patch(t, alice, { dueDate: "2026-11-05" })).status).toBe(400);
    expect((await patch(t, alice, { startDate: "2026-11-25" })).status).toBe(400);
    expect(await card(t.id, alice)).toMatchObject({
      startDate: "2026-11-10",
      dueDate: "2026-11-20",
      version: t.version,
    });
    // Clearing the due date clears or refuses the start; it never leaves a start without a due date.
    const cleared = await patch(t, alice, { dueDate: null });
    if (cleared.status === 200) expect(TaskCardSchema.parse(await cleared.json()).startDate).toBeNull();
    else expect(cleared.status).toBe(400);
  }));

it("task assignees: only active non-guest members, no duplicates, at most ten", async () => {
  const p = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "guest"],
  ]);
  try {
    const alice = await token();
    // Eve is not a member, Bob is a guest.
    for (const assigneeIds of [[FIXTURES.eve], [FIXTURES.bob], [randomUUID()]]) {
      const r = await newTask(p.projectId, alice, { assigneeIds });
      expect([400, 404, 409], JSON.stringify(assigneeIds)).toContain(r.status);
    }
    expect(
      (await newTask(p.projectId, alice, { assigneeIds: [FIXTURES.alice, FIXTURES.alice] })).status,
    ).toBe(400);
    const eleven = Array.from({ length: 11 }, () => randomUUID());
    expect((await newTask(p.projectId, alice, { assigneeIds: eleven })).status).toBe(400);
    const ok = await newTask(p.projectId, alice, { assigneeIds: [FIXTURES.alice] });
    expect(ok.status).toBe(201);
    expect(TaskCardSchema.parse(await ok.json()).assignees.map((a) => a.id)).toEqual([FIXTURES.alice]);
  } finally {
    await dropScratchProject(p.projectId);
  }
});

it("description: links only to http(s)/mailto, scripts and unknown nodes refused", async () =>
  withProject(async (p, alice) => {
    const doc = (href: string) => ({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "ссылка", marks: [{ type: "link", attrs: { href } }] }],
        },
      ],
    });
    for (const href of ["https://example.com", "mailto:a@example.com"])
      expect((await newTask(p, alice, { description: doc(href) })).status, href).toBe(201);
    for (const href of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,x",
      " javascript:alert(1)",
    ])
      expect((await newTask(p, alice, { description: doc(href) })).status, href).toBe(400);
    const iframe = { type: "doc", content: [{ type: "iframe", attrs: { src: "https://example.com" } }] };
    expect((await newTask(p, alice, { description: iframe })).status).toBe(400);
  }));
