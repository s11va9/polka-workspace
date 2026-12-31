import { openFixturePage } from "../open-page.js";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { Project, Task, TaskCard, Profile } from "@polka/contracts";
import { signIn } from "../sign-in.js";

// OIDC is real. These fixtures isolate shell presentation, keyboard interaction and the data
// already loaded by its API client. workspace/roles specs exercise real persisted mutations/ACL.
const firstId = "10000000-0000-4000-8000-000000000201";
const secondId = "10000000-0000-4000-8000-000000000202";
const firstName = "Первая рабочая полка";
const secondName = "Вторая рабочая полка";
const otherTask = "Задача другого проекта";
const privateName = "Закрытая полка другого сотрудника";
const capabilities: Project["capabilities"] = [
  "read",
  "create",
  "edit_fields",
  "change_status",
  "manage_structure",
  "comment",
  "attach",
  "invite",
  "manage_members",
  "share",
  "export",
  "administer",
];
const profile: Profile = {
  id: "00000000-0000-4000-8000-000000000101",
  name: "Алиса",
  organizationId: "00000000-0000-4000-8000-000000000001",
  globalRole: "user",
  accountType: "internal",
  email: "alice@polka.test",
  position: null,
  language: "auto",
  version: 1,
};
const project = (id: string, name: string, taskCount: number): Project => ({
  id,
  name,
  taskCount,
  role: "manager",
  capabilities,
  archived: false,
  version: 1,
});
let numbered = 0;
const task = (id: string, title: string, status: Task["status"], projectId = firstId): Task => ({
  id,
  key: `PLK-${++numbered}`,
  title,
  projectId,
  status,
  type: "task",
  priority: "medium",
  dueDate: null,
  assignees: [],
  version: 1,
  createdAt: "2026-10-09T00:00:00.000Z",
  updatedAt: "2026-10-09T00:00:00.000Z",
});
// Commands answer with the full card (F-009); lists carry the summary only.
const card = (summary: Task): TaskCard => ({
  ...summary,
  description: null,
  followers: [],
  createdBy: profile.id,
});
type TaskCommand = {
  commandId: string;
  expectedVersion?: number;
  payload: { projectId?: string; title?: string; status?: Task["status"] };
};
type FixtureOptions = {
  projectsGate?: Promise<void>;
  tasksGate?: Promise<void>;
  taskStatus?: () => number;
  empty?: boolean;
};
async function fixtureApi(page: Page, options: FixtureOptions = {}) {
  const state = {
    projects: options.empty ? [] : [project(firstId, firstName, 3), project(secondId, secondName, 1)],
    tasks: [
      task("10000000-0000-4000-8000-000000000401", "Уточнить смету", "todo"),
      task("10000000-0000-4000-8000-000000000402", "Связать отчёт", "doing"),
      task("10000000-0000-4000-8000-000000000403", "Закрыть период", "done"),
      task("10000000-0000-4000-8000-000000000404", otherTask, "todo", secondId),
    ],
    requests: [] as string[],
    commands: [] as { method: string; path: string; body: TaskCommand }[],
    createFailures: 0,
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname;
    const respond = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "authorization,content-type",
          "access-control-allow-methods": "GET,POST,PATCH,OPTIONS",
        },
        body: status === 204 ? "" : JSON.stringify(body),
      });
    if (method === "OPTIONS") return respond(null, 204);
    state.requests.push(`${method} ${path}${url.search}`);
    if (path === "/api/v1/me" && method === "GET") return respond(profile);
    if (path === "/api/v1/me/work" && method === "POST")
      return respond({
        tasks: [],
        total: 0,
        checklistDone: 0,
        checklistTotal: 0,
        nextCursor: null,
        revision: "1",
      });
    if (path === "/api/v1/search" && method === "GET") {
      if (options.taskStatus?.() === 503)
        return respond({ code: "unavailable", message: "Поиск недоступен" }, 503);
      const needle = (url.searchParams.get("q") ?? "").toLocaleLowerCase("ru");
      const items = [
        ...state.projects.map((p) => ({
          kind: "project",
          id: p.id,
          title: p.name,
          snippet: "",
          key: null,
          projectId: p.id,
          projectName: p.name,
        })),
        ...state.tasks
          .filter((t) => state.projects.some((p) => p.id === t.projectId))
          .map((t) => ({
            kind: "task",
            id: t.id,
            title: t.title,
            snippet: "",
            key: t.key,
            projectId: t.projectId,
            projectName: state.projects.find((p) => p.id === t.projectId)!.name,
          })),
      ].filter((item) => item.title.toLocaleLowerCase("ru").includes(needle));
      return respond({ items, total: items.length, nextOffset: null });
    }
    if (method === "GET" && /^\/api\/v1\/projects\/[^/]+\/(fields|views)$/.test(path)) return respond([]);
    if (method === "POST" && /^\/api\/v1\/projects\/[^/]+\/task-query$/.test(path)) {
      const status = options.taskStatus?.() ?? 200;
      if (status !== 200) return respond({ code: "unavailable", message: "Задачи недоступны" }, status);
      const tasks = state.tasks
        .filter((t) => t.projectId === path.split("/")[4])
        .map((t) => ({ ...t, fields: [] }));
      return respond({
        tasks,
        total: tasks.length,
        checklistDone: 0,
        checklistTotal: 0,
        nextCursor: null,
        revision: String(tasks.reduce((n, t) => n + t.version, 0)),
      });
    }

    if (path === "/api/v1/shelf/summaries" && method === "GET")
      return respond(
        state.projects
          .filter((p) => !p.archived)
          .map((p) => ({
            projectId: p.id,
            total: p.taskCount,
            completed: 0,
            inProgress: 0,
            undated: p.taskCount,
            firstStart: null,
            lastDue: null,
            firstOpenDue: null,
          })),
      );
    if (path === "/api/v1/projects" && method === "GET") {
      await options.projectsGate;
      return respond(state.projects);
    }
    const boardFor = (projectId: string) => ({
      id: projectId,
      projectId,
      name: "Основная",
      position: 0,
      version: state.tasks.filter((t) => t.projectId === projectId).reduce((v, t) => v + t.version, 1),
      archived: false,
      taskCount: state.tasks.filter((t) => t.projectId === projectId).length,
    });
    const columnsFor = (projectId: string) =>
      ["Идеи", "В работе", "На проверке", "Готово"].map((name, i) => ({
        id: projectId.replace("10000000", "2000000" + i),
        boardId: projectId,
        name,
        position: i,
        state: ["todo", "doing", "doing", "done"][i],
        tone: ["purple", "blue", "orange", "sage"][i],
        version: 1,
        archived: false,
      }));
    if (method === "GET" && /^\/api\/v1\/projects\/[^/]+\/boards$/.test(path))
      return respond([boardFor(path.split("/")[4]!)]);
    if (method === "GET" && /^\/api\/v1\/boards\/[^/]+$/.test(path)) {
      await options.tasksGate;
      const status = options.taskStatus?.() ?? 200;
      if (status !== 200) return respond({ code: "unavailable", message: "Временно недоступно" }, status);
      const id = path.split("/")[4]!,
        columns = columnsFor(id);
      return respond({
        board: boardFor(id),
        columns: columns.map((c, i) => {
          const tasks = state.tasks
            .filter((t) => t.projectId === id && t.status === c.state && i !== 2)
            .map((t) => ({ ...t, boardId: id, columnId: c.id }));
          return {
            ...c,
            stats: { total: tasks.length, checklistDone: 0, checklistTotal: 0 },
            tasks,
            nextCursor: null,
          };
        }),
      });
    }
    if (path === "/api/v1/tasks" && method === "GET") {
      await options.tasksGate;
      const status = options.taskStatus?.() ?? 200;
      if (status !== 200) return respond({ code: "unavailable", message: "Временно недоступно" }, status);
      return respond(state.tasks.filter((item) => item.projectId === url.searchParams.get("projectId")));
    }
    if (method === "GET" && /^\/api\/v1\/projects\/[^/]+\/members$/.test(path)) return respond([]);
    if (path === "/api/v1/tasks" && method === "POST") {
      const body = request.postDataJSON() as TaskCommand;
      state.commands.push({ method, path, body });
      if (state.createFailures-- > 0)
        return respond({ code: "unavailable", message: "Повторите позже" }, 503);
      const created = task(randomUUID(), body.payload.title!, "todo", body.payload.projectId);
      state.tasks.push(created);
      return respond(card(created), 201);
    }
    if (method === "GET" && /^\/api\/v1\/tasks\/[^/]+$/.test(path)) {
      const ref = decodeURIComponent(path.split("/").at(-1)!);
      const found = state.tasks.find((item) => item.id === ref || item.key === ref);
      return found ? respond(card(found)) : respond({ code: "not_found", message: "Объект не найден" }, 404);
    }
    if (method === "PATCH" && /^\/api\/v1\/tasks\/[^/]+$/.test(path)) {
      const body = request.postDataJSON() as TaskCommand;
      state.commands.push({ method, path, body });
      const existing = state.tasks.find((item) => path.endsWith(`/${item.id}`));
      if (!existing) return respond({ code: "not_found", message: "Объект не найден" }, 404);
      if (existing.version !== body.expectedVersion)
        return respond({ code: "conflict", message: "Данные уже изменены" }, 409);
      Object.assign(existing, body.payload, { version: existing.version + 1 });
      return respond(card(existing));
    }
    // Unknown routes stay denied; real search ACL semantics are covered by search/permission suites.
    return respond({ code: "not_found", message: "Объект не найден" }, 404);
  });
  return state;
}
async function login(page: Page) {
  await page.goto("/");

  await signIn(page, "alice");
  await expect(page.getByTestId("working-shell")).toBeVisible();
}
async function openPalette(page: Page) {
  await page.getByRole("button", { name: "Поиск по полке", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Поиск по полке", exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}
function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

test("light and dark themes visibly change the working area and survive reload", async ({
  page,
}, testInfo) => {
  await fixtureApi(page);
  await login(page);
  const shell = page.getByTestId("working-shell");
  await expect(shell).toHaveAttribute("data-theme", /^(light|dark)$/);
  await expect(page.getByRole("heading", { name: firstName, level: 1 })).toBeVisible();
  const sidebar = (await page.locator("#shell-sidebar").boundingBox())!;
  const main = (await page.locator(".shell-main").boundingBox())!;
  expect(sidebar.x).toBe(0);
  expect(main.x).toBeCloseTo(sidebar.width);
  expect(main.width).toBeGreaterThan(sidebar.width);
  const initial = await shell.getAttribute("data-theme");
  const background = await page
    .locator(".shell-main")
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.screenshot({
    path: testInfo.outputPath(`working-shell-${initial}.png`),
    animations: "disabled",
  });
  const next = initial === "light" ? "dark" : "light";
  await page.getByRole("button", { name: "Сменить тему", exact: true }).click();
  await expect(shell).toHaveAttribute("data-theme", next);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("polka.theme"))).toBe(next);
  const changed = await page
    .locator(".shell-main")
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(changed).not.toBe(background);
  await page.screenshot({ path: testInfo.outputPath(`working-shell-${next}.png`), animations: "disabled" });
  await page.reload();
  await expect(shell).toHaveAttribute("data-theme", next);
  await expect(page.getByRole("heading", { name: firstName, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Сменить тему", exact: true }).click();
  await expect(shell).toHaveAttribute("data-theme", initial!);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("polka.theme"))).toBe(initial);
});

async function expectHeaderRow(bar: Locator, title: Locator) {
  const search = bar.getByRole("button", { name: "Поиск по полке" });
  const [heading, button] = await Promise.all([title.boundingBox(), search.boundingBox()]);
  expect(heading!.width).toBeGreaterThan(80);
  expect(heading!.x + heading!.width).toBeLessThanOrEqual(button!.x);
  expect(heading!.y + heading!.height / 2).toBeCloseTo(button!.y + button!.height / 2, 0);
  expect(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
}

test("the project title and global actions share a single row at desktop and mobile widths", async ({
  page,
}) => {
  await fixtureApi(page);
  await login(page);
  const bar = page.locator(".shell-topbar");
  const title = bar.getByRole("heading", { name: firstName, level: 1 });
  const invite = bar.getByRole("button", { name: "Пригласить", exact: true });
  const details = bar.getByRole("button", { name: "Сведения о проекте" });
  await expect(title).toBeVisible();
  const projectTabs = page.getByRole("navigation", { name: "Представления проекта" });
  for (const width of [1440, 1180, 1060, 1024, 980, 840, 768, 641, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() => projectTabs.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.clientHeight <= 50))
      .toBe(true);
    if (width === 1024)
      await expect(projectTabs.getByRole("button", { name: "Документы", exact: true })).toBeVisible();
    if (width === 840)
      await expect(projectTabs.getByRole("button", { name: "Ещё", exact: true })).toBeVisible();
    if (width >= 1024 || width <= 641) await expect(width >= 1024 ? invite : details).toBeVisible();
    await expectHeaderRow(bar, title);
  }
  const tabs = page.getByRole("navigation", { name: "Представления проекта" });
  const top = (await tabs.boundingBox())!.y;
  await details.click();
  await expect(invite).toBeVisible();
  await expect(details).toHaveAttribute("aria-expanded", "true");
  expect((await tabs.boundingBox())!.y).toBe(top);
  await page.keyboard.press("Escape");
  await expect(invite).toBeHidden();
  await expect(details).toBeFocused();
});

test("workspace sections keep a single title and the same controls in the top bar", async ({ page }) => {
  const api = await fixtureApi(page);
  api.projects.push({ ...project(randomUUID(), "Проект из архива", 0), archived: true });
  await login(page);
  const bar = page.locator(".shell-topbar");
  const sidebar = page.locator("#shell-sidebar");
  for (const name of [
    "Моя работа",
    "Избранное",
    "Проекты и задачи",
    "База знаний",
    "Приглашения",
    "Архив проектов",
  ]) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await sidebar.getByRole("button", { name, exact: true }).click();
    const title = bar.getByRole("heading", { name, level: 1, exact: true });
    await expect(title).toBeVisible();
    await expect(page.getByRole("heading", { name, level: 1, exact: true })).toHaveCount(1);
    await expect(bar.getByRole("button", { name: "Сведения о проекте" })).toHaveCount(0);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expectHeaderRow(bar, title);
      expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await bar.getByRole("button", { name: "Моя полка" }).click();
  await expect(bar.getByRole("heading", { name: "Моя работа", level: 1 })).toBeVisible();
});

test("global palette searches allowed projects/tasks, supports Ctrl/Cmd+K and restores Escape focus", async ({
  page,
}) => {
  const api = await fixtureApi(page);
  await login(page);
  await expect(page.getByTestId("task-row")).toHaveCount(3);
  const opener = page.getByRole("button", { name: "Поиск по полке", exact: true });
  const palette = page.getByRole("dialog", { name: "Поиск по полке", exact: true });
  const input = palette.getByRole("combobox", { name: "Поиск по полке", exact: true });
  await opener.focus();
  await page.keyboard.press("Control+k");
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(palette).not.toBeVisible();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Meta+k");
  await expect(input).toBeFocused();
  await input.fill(secondName);
  await expect(palette.getByRole("option").filter({ hasText: secondName })).toBeVisible();
  await input.press("Enter");
  await expect(palette).not.toBeVisible();
  await expect(page.getByRole("heading", { name: secondName, level: 1 })).toBeVisible();
  await expect(page.getByTestId("task-row").filter({ hasText: otherTask })).toBeVisible();
  await openPalette(page);
  await input.fill(firstName);
  await palette.getByRole("option").filter({ hasText: firstName }).click();
  await expect(page.getByRole("heading", { name: firstName, level: 1 })).toBeVisible();
  await openPalette(page);
  await input.fill(otherTask);
  await expect(palette.getByRole("option").filter({ hasText: otherTask })).toBeVisible();
  await input.fill(privateName);
  await expect(palette.getByText(/Ничего не найдено/)).toBeVisible();
  await expect(palette.getByRole("option")).toHaveCount(0);
  await input.fill("Уточнить смету");
  await palette.getByRole("option").filter({ hasText: "Уточнить смету" }).click();
  await expect(page.getByRole("dialog", { name: "Задача", exact: true })).toBeVisible();
  expect(api.requests.some((entry) => entry.startsWith("GET /api/v1/search?"))).toBe(true);
  expect(
    api.requests.filter(
      (entry) => /^GET \/api\/v1\/tasks(?:\?|$)/.test(entry) && !entry.includes("projectId="),
    ),
  ).toEqual([]);
});

test("board and list show the same real task/version and details never duplicate a status select", async ({
  page,
}) => {
  const api = await fixtureApi(page);
  await login(page);
  await expect(page.getByTestId("task-row")).toHaveCount(3);
  await expect(page.getByRole("region", { name: "Колонка На проверке", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Список", exact: true }).click();
  for (const [title, status] of [
    ["Уточнить смету", "todo"],
    ["Связать отчёт", "doing"],
    ["Закрыть период", "done"],
  ])
    await expect(page.getByRole("combobox", { name: `Статус задачи ${title}`, exact: true })).toHaveValue(
      status!,
    );
  const status = page.getByRole("combobox", { name: "Статус задачи Уточнить смету", exact: true });
  expect(await status.evaluate((element) => element.tagName)).toBe("SELECT");
  await status.selectOption("doing");
  await expect.poll(() => api.commands.length).toBe(1);
  await expect(status).toHaveValue("doing");
  expect(api.commands[0]).toMatchObject({
    method: "PATCH",
    path: "/api/v1/tasks/10000000-0000-4000-8000-000000000401",
    body: { expectedVersion: 1, payload: { status: "doing" } },
  });
  expect(api.commands[0]!.body.commandId).toMatch(/^[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Список", exact: true }).click();
  await expect(status).toHaveValue("doing");
  await status.selectOption("done");
  await expect.poll(() => api.commands.length).toBe(2);
  await expect(status).toHaveValue("done");
  expect(api.commands[1]).toMatchObject({
    method: "PATCH",
    path: "/api/v1/tasks/10000000-0000-4000-8000-000000000401",
    body: { expectedVersion: 2, payload: { status: "done" } },
  });
  expect(api.commands[1]!.body.commandId).not.toBe(api.commands[0]!.body.commandId);
  const palette = await openPalette(page);
  await palette.getByRole("combobox", { name: "Поиск по полке", exact: true }).fill("Уточнить смету");
  await palette.getByRole("option").filter({ hasText: "Уточнить смету" }).click();
  const drawer = page.getByRole("dialog", { name: "Задача", exact: true });
  await expect(drawer.getByLabel("Название задачи", { exact: true })).toHaveValue("Уточнить смету");
  await expect(drawer.getByRole("combobox", { name: "Статус в карточке", exact: true })).toHaveCount(1);
  await expect(
    page.getByRole("combobox", { name: "Статус задачи Уточнить смету", exact: true, includeHidden: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(drawer).not.toBeVisible();
  await page.getByRole("button", { name: "Список", exact: true }).click();
  await expect(status).toHaveValue("done");
  await page.getByRole("button", { name: /^Доска - / }).click();
  await expect(page.getByRole("region", { name: "Колонка Готово", exact: true })).toContainText(
    "Уточнить смету",
  );
  await expect(status).toHaveCount(0);
});

test("a failed create preserves the draft and reuses the command ID on an explicit retry", async ({
  page,
}) => {
  const api = await fixtureApi(page);
  api.createFailures = 1;
  await login(page);
  await expect(page.getByTestId("task-row")).toHaveCount(3);
  const title = "Повтор команды без дубликата";
  await page.getByRole("button", { name: "Новая задача", exact: true }).click();
  const input = page.getByRole("textbox", { name: "Название новой задачи", exact: true });
  await input.fill(title);
  await page.getByRole("button", { name: "Добавить задачу", exact: true }).click();
  await expect(page.getByRole("alert").last()).toContainText("Создание не подтверждено");
  await expect(input).toHaveValue(title);
  await expect(page.getByTestId("task-row").filter({ hasText: title })).toHaveCount(0);
  await page.getByRole("button", { name: "Добавить задачу", exact: true }).click();
  await expect(page.getByTestId("task-row").filter({ hasText: title })).toHaveCount(1);
  await expect(page.getByRole("dialog", { name: "Новая задача" })).toBeHidden();
  const creates = api.commands.filter((entry) => entry.method === "POST");
  expect(creates).toHaveLength(2);
  expect(creates[1]!.body).toEqual(creates[0]!.body);
  expect(creates[0]!.body.payload).toMatchObject({ projectId: firstId, boardId: firstId, title });
});

test("task drafts and their retry IDs survive project and section navigation", async ({ page }) => {
  const api = await fixtureApi(page);
  api.createFailures = 1;
  await login(page);
  await expect(page.getByTestId("task-row")).toHaveCount(3);
  const title = "Черновик после возврата";
  await page.getByRole("button", { name: "Новая задача", exact: true }).click();
  const input = page.getByRole("textbox", { name: "Название новой задачи", exact: true });
  await input.fill(title);
  await page.getByRole("button", { name: "Добавить задачу", exact: true }).click();
  await expect(page.getByRole("alert").last()).toContainText("Создание не подтверждено");
  await page.keyboard.press("Escape");
  await page
    .getByRole("navigation", { name: "Проекты на полке", exact: true })
    .getByRole("button", { name: secondName, exact: true })
    .click();
  await page.getByRole("button", { name: "Новая задача", exact: true }).click();
  await expect(input).toHaveValue("");
  await input.fill("Другой черновик");
  await page.keyboard.press("Escape");
  await page
    .getByRole("navigation", { name: "Проекты на полке", exact: true })
    .getByRole("button", { name: firstName, exact: true })
    .click();
  await page.getByRole("button", { name: "Новая задача", exact: true }).click();
  await expect(input).toHaveValue(title);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "База знаний", exact: true }).click();
  await page.getByRole("button", { name: "Проекты и задачи", exact: true }).click();
  await page.getByRole("link", { name: "Открыть проект: " + firstName, exact: true }).click();
  await page.getByRole("button", { name: "Новая задача", exact: true }).click();
  await expect(input).toHaveValue(title);
  await page.getByRole("button", { name: "Добавить задачу", exact: true }).click();
  await expect(page.getByTestId("task-row").filter({ hasText: title })).toHaveCount(1);
  await expect(page.getByRole("dialog", { name: "Новая задача" })).toBeHidden();
  const creates = api.commands.filter((entry) => entry.method === "POST");
  expect(creates).toHaveLength(2);
  expect(creates[1]!.body).toEqual(creates[0]!.body);
});

test("mobile navigation traps keyboard focus, restores its opener and fits the viewport", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixtureApi(page);
  await login(page);
  await expect(page.getByRole("heading", { name: firstName, level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Навигационная цепочка", exact: true })).toBeVisible();
  const opener = page.getByRole("button", { name: "Открыть навигацию", exact: true });
  const navigation = page.getByRole("dialog", { name: "Навигация", exact: true });
  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(navigation).toBeVisible();
  await expect(navigation.getByRole("button", { name: "Проекты и задачи", exact: true })).toBeVisible();
  for (let index = 0; index < 14; index++) {
    await page.keyboard.press("Tab");
    await expect
      .poll(() => navigation.evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  await expect
    .poll(() => navigation.evaluate((element) => element.contains(document.activeElement)))
    .toBe(true);
  await page.keyboard.press("Escape");
  await expect(navigation).not.toBeVisible();
  await expect(opener).toBeFocused();
  await opener.click();
  await navigation.getByRole("button", { name: "Закрыть навигацию", exact: true }).click();
  await expect(navigation).not.toBeVisible();
  await expect(opener).toBeFocused();
  const tabs = page.getByRole("navigation", { name: "Представления проекта" });
  const more = tabs.getByRole("button", { name: /Ещё/ });
  await expect(more).toBeInViewport();
  await expect(tabs.getByRole("button", { name: "Календарь", exact: true })).toBeHidden();
  await more.click();
  await expect(page.getByRole("menuitemradio")).toHaveText([
    "Календарь",
    "Гантт",
    "Время",
    "Участники",
    "Документы",
  ]);
  await page.getByRole("menuitemradio", { name: "Календарь", exact: true }).click();
  await expect(page).toHaveURL(/view=calendar/u);
  await expect(more).toHaveText("Календарь");
  await more.click();
  await expect(page.getByRole("menuitemradio", { name: "Календарь", exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  const size = await page.evaluate(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(size.document).toBeLessThanOrEqual(size.viewport);
  await page.screenshot({ path: testInfo.outputPath("working-shell-mobile.png"), animations: "disabled" });
  await opener.click();
  await navigation.getByRole("link", { name: "Полка — Моя работа" }).click();
  await expect(navigation).toBeHidden();
  await expect(page.getByRole("heading", { name: "Моя работа", level: 1 })).toBeVisible();
  await opener.click();
  await expect(navigation.getByRole("button", { name: "Моя работа", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Открыть проекты", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Проекты и задачи", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Открыть проект: " + firstName, exact: true }).click();
  await expect(page.getByRole("heading", { name: firstName, level: 1 })).toBeVisible();
  await expect(page.getByTestId("task-row")).toHaveCount(3);
});

test("project and task loading render before their data, while an empty shelf remains useful", async ({
  page,
}) => {
  const projects = deferred();
  const tasks = deferred();
  await fixtureApi(page, { projectsGate: projects.promise, tasksGate: tasks.promise });
  try {
    await login(page);
    await expect(page.getByText("Загружаем проекты…", { exact: true })).toBeVisible();
    await expect(page.getByTestId("task-row")).toHaveCount(0);
    projects.release();
    await expect(page.getByRole("heading", { name: firstName, level: 1 })).toBeVisible();
    await expect(page.getByText("Загружаем доску…", { exact: true })).toBeVisible();
    await expect(page.getByTestId("task-row")).toHaveCount(0);
    tasks.release();
    await expect(page.getByTestId("task-row")).toHaveCount(3);
  } finally {
    projects.release();
    tasks.release();
  }
  await page.unroute("**/api/v1/**");
  await fixtureApi(page, { empty: true });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Моя полка", level: 1 })).toBeVisible();
  await expect(page.getByText("Полка пока пуста.", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Название проекта", exact: true })).toBeVisible();
  await expect(page.getByTestId("task-row")).toHaveCount(0);
});

test("a failed task load offers retry and cannot invent private or synthetic search results", async ({
  page,
}) => {
  let failing = true;
  await fixtureApi(page, { taskStatus: () => (failing ? 503 : 200) });
  await login(page);
  await expect(page.getByText(/Не удалось загрузить доску/)).toBeVisible();
  await expect(page.getByTestId("task-row")).toHaveCount(0);
  const palette = await openPalette(page);
  await palette.getByRole("combobox", { name: "Поиск по полке", exact: true }).fill("Уточнить смету");
  await expect(palette.getByRole("option")).toHaveCount(0);
  await expect(palette.getByText("Не удалось выполнить поиск.", { exact: true })).toBeVisible();
  await expect(palette.getByText("Ничего не найдено.", { exact: true })).toHaveCount(0);
  await expect(page.getByText(privateName, { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(palette).not.toBeVisible();
  failing = false;
  await page
    .getByRole("region", { name: `Задачи проекта ${firstName}`, exact: true })
    .getByRole("button", { name: "Повторить", exact: true })
    .click();
  await expect(page.getByTestId("task-row")).toHaveCount(3);
  await expect(page.getByText(/Не удалось загрузить доску/)).toHaveCount(0);
});

test("a transient foreground authorization error keeps the notes editor and its Y.Doc mounted", async ({
  page,
}) => {
  // The real collab document/session is necessary here: recreating an editor can lose offline updates.
  await login(page);
  await openFixturePage(page);
  const content = page.getByRole("textbox", { name: "Содержимое документа", exact: true });
  await expect(
    page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
  ).toHaveText("Сохранено");
  await content.evaluate((element) => {
    (window as Window & { shellEditorElement?: Element }).shellEditorElement = element;
  });
  const marker = "Контекст при сбое авторизации " + randomUUID();
  await content.fill(marker);
  await expect(
    page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
  ).toHaveText("Сохранено");
  let failed = 0;
  let rejectProfile = true;
  await page.route("**/api/v1/me", (route) => {
    if (route.request().method() !== "GET" || !rejectProfile) return route.continue();
    failed++;
    return route.fulfill({
      status: 401,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ code: "unauthorized", message: "Сессия временно недоступна" }),
    });
  });
  await page.evaluate(() =>
    (() => {
      const descriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      window.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
      window.dispatchEvent(new Event("visibilitychange"));
      if (descriptor) Object.defineProperty(document, "visibilityState", descriptor);
      else delete (document as unknown as Record<string, unknown>).visibilityState;
    })(),
  );
  await expect.poll(() => failed).toBeGreaterThanOrEqual(1);
  await expect(content).toContainText(marker);
  expect(
    await content.evaluate(
      (element) => element === (window as Window & { shellEditorElement?: Element }).shellEditorElement,
    ),
  ).toBe(true);
  rejectProfile = false;
  const recovered = page.waitForResponse(
    (response) => response.url().endsWith("/api/v1/me") && response.ok(),
  );
  await page.evaluate(() =>
    (() => {
      const descriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      window.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
      window.dispatchEvent(new Event("visibilitychange"));
      if (descriptor) Object.defineProperty(document, "visibilityState", descriptor);
      else delete (document as unknown as Record<string, unknown>).visibilityState;
    })(),
  );
  await recovered;
  await expect(content).toContainText(marker);
  expect(
    await content.evaluate(
      (element) => element === (window as Window & { shellEditorElement?: Element }).shellEditorElement,
    ),
  ).toBe(true);
});

test("the resizable sidebar persists its keyboard-set width after reload", async ({ page }) => {
  await fixtureApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const grip = page.getByRole("separator", { name: "Ширина боковой панели" });
  await grip.press("Home");
  const min = Number(await grip.getAttribute("aria-valuemin"));
  await expect(grip).toHaveAttribute("aria-valuenow", String(min));
  await grip.press("Shift+ArrowRight");
  await expect(grip).toHaveAttribute("aria-valuenow", String(min + 32));
  await page.getByRole("button", { name: "Свернуть навигацию" }).click();
  await page.reload();
  await expect(grip).toHaveCount(0);
  await page.getByRole("button", { name: "Развернуть навигацию" }).click();
  await expect(grip).toHaveAttribute("aria-valuenow", String(min + 32));
});

test("an unavailable lazy view lets the user reopen the same project view", async ({ page }) => {
  await fixtureApi(page);
  await login(page);
  const oldChunk = /\/assets\/dates-[\w-]+\.js$/;
  await page.route(oldChunk, (route) => route.fulfill({ status: 404, body: "" }));
  await page.getByRole("button", { name: "Календарь", exact: true }).click();
  const recovery = page.getByRole("alert").filter({ hasText: "Не удалось открыть раздел" });
  await expect(recovery).toBeVisible();
  const requestedUrl = page.url();
  await page.unroute(oldChunk);
  await recovery.getByRole("button", { name: "Обновить страницу" }).click();
  await expect(page.getByLabel("Дата календаря", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(requestedUrl);
});
