import { test, expect, type Page } from "@playwright/test";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
// QA 2026-10-20: what a person can break by typing, clicking fast or following links.
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
async function project(name?: string) {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  if (name) await db.query("UPDATE projects SET name=$2 WHERE id=$1", [p.projectId, name]);
  return p;
}
async function task(projectId: string, payload: Record<string, unknown>) {
  const r = await request("/api/v1/tasks", await token(), "POST", command({ projectId, ...payload }));
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
async function openBoard(page: Page, key: string) {
  await page.goto("/?task=" + key);

  await signIn(page, "alice");
  await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
}
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

test("markup in project and task names is shown as text on the shelf, board, card, search and «Моя работа»", async ({
  page,
}) => {
  const payload = '<img src=x onerror="window.pwned=1">';
  const p = await project("Проект " + payload);
  let alerted = false;
  page.on("dialog", async (d) => {
    alerted = true;
    await d.dismiss();
  });
  try {
    const today = new Date().toLocaleDateString("sv");
    const t = await task(p.projectId, {
      title: "Задача " + payload,
      assigneeIds: [FIXTURES.alice],
      dueDate: today,
    });
    await openBoard(page, t.key);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Проект " + payload);
    await expect(page.locator(".project-nav")).toContainText("Проект " + payload);
    await expect(page.getByTestId("task-row").first()).toContainText("Задача " + payload);
    await page.getByRole("button", { name: "Открыть задачу: Задача " + payload }).click();
    await expect(page.getByTestId("task-card-panel")).toContainText(t.key);
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog").getByRole("combobox").fill("onerror");
    await expect(page.getByRole("dialog")).toContainText("Задача " + payload, { timeout: 15000 });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Моя работа" }).click();
    await expect(page.getByText("Задача " + payload).first()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { pwned?: number }).pwned)).toBeUndefined();
    expect(await page.locator("img[src='x']").count()).toBe(0);
    expect(alerted).toBe(false);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("a 120-character project name and a 200-character unbroken task title fit desktop and phone", async ({
  page,
}) => {
  const p = await project("Ж".repeat(120));
  try {
    const t = await task(p.projectId, { title: "Щ".repeat(200) });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBoard(page, t.key);
    const row = page.getByTestId("task-row").first();
    await expect(row).toBeVisible();
    expect(await noOverflow(page), "document overflows at 1440").toBe(true);
    // The card text stays inside the card instead of spilling over neighbouring columns.
    expect(await row.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), "board card overflows").toBe(true);
    const heading = page.getByRole("heading", { level: 1 });
    expect(
      await heading.evaluate((e) => e.getBoundingClientRect().right <= innerWidth + 1),
      "project heading runs off screen",
    ).toBe(true);
    await row.getByRole("button", { name: /^Открыть задачу:/ }).click();
    const panel = page.getByTestId("task-card-panel");
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), "task card overflows").toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await noOverflow(page), "document overflows at 390 with the card open").toBe(true);
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    expect(await noOverflow(page), "document overflows at 390").toBe(true);
    await page.screenshot({ path: ".local/evidence/qa-long-names-mobile.png", fullPage: true });
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("pressing Enter twice and clicking create in a row makes exactly one task", async ({ page }) => {
  const p = await project();
  try {
    const seed = await task(p.projectId, { title: "Опора" });
    await openBoard(page, seed.key);
    await page.getByRole("button", { name: "Добавить задачу", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Новая задача" });
    const title = "Одна " + randomUUID().slice(0, 6);
    await dialog.getByRole("textbox", { name: "Название новой задачи" }).fill(title);
    await dialog.getByRole("textbox", { name: "Название новой задачи" }).press("Enter");
    await dialog
      .getByRole("textbox", { name: "Название новой задачи" })
      .press("Enter")
      .catch(() => undefined);
    await dialog
      .getByRole("button", { name: "Добавить задачу", exact: true })
      .click({ timeout: 1000 })
      .catch(() => undefined);
    await expect(page.getByTestId("task-row").filter({ hasText: title })).toHaveCount(1);
    await page.reload();
    await expect(page.getByTestId("working-shell")).toBeVisible();
    const rows = await db.query("SELECT count(*)::int AS n FROM tasks WHERE project_id=$1 AND title=$2", [
      p.projectId,
      title,
    ]);
    expect(rows.rows[0].n).toBe(1);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("a link to a missing or foreign task explains itself and reveals nothing", async ({ page }) => {
  const mine = await project();
  const theirs = await scratchProject([[FIXTURES.eve, "manager"]], undefined, db);
  try {
    const own = await task(mine.projectId, { title: "Своя" });
    const secretTitle = "Чужая тайна " + randomUUID().slice(0, 6);
    const r = await request(
      "/api/v1/tasks",
      await token("eve"),
      "POST",
      command({ projectId: theirs.projectId, title: secretTitle }),
    );
    const secret = TaskCardSchema.parse(await r.json());
    await openBoard(page, own.key);
    for (const key of [secret.key, "PLK-999999999"]) {
      await page.goto("/?task=" + encodeURIComponent(key));
      await expect(page.getByTestId("working-shell")).toBeVisible();
      await expect(page.locator("body")).not.toContainText(secretTitle);
      // Something must tell the person the task cannot be opened, instead of an empty or spinning panel.
      await expect(
        page.getByText(/не найден|недоступн|нет доступа|Не удалось/i).first(),
        "no explanation for " + key,
      ).toBeVisible({ timeout: 10000 });
    }
  } finally {
    await page.close();
    await dropScratchProject(mine.projectId, db);
    await dropScratchProject(theirs.projectId, db);
  }
});

test("the browser Back button closes an opened card and stays in the app", async ({ page }) => {
  const p = await project();
  try {
    const t = await task(p.projectId, { title: "Назад " + randomUUID().slice(0, 6) });
    await openBoard(page, t.key);
    await page.getByRole("button", { name: "Открыть задачу: " + t.title }).click();
    await expect(page.getByTestId("task-card-panel")).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId("working-shell"), "Back left the application").toBeVisible();
    await expect(page.getByTestId("task-card-panel"), "Back did not close the card").toBeHidden();
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("the card explains a due date before the start date and keeps the saved dates", async ({ page }) => {
  const p = await project();
  try {
    const t = await task(p.projectId, { title: "Сроки", startDate: "2026-11-10", dueDate: "2026-11-20" });
    await openBoard(page, t.key);
    await page.getByRole("button", { name: "Открыть задачу: Сроки" }).click();
    const panel = page.getByTestId("task-card-panel");
    await panel.getByLabel("Срок задачи").fill("2026-11-05");
    await expect(panel.getByRole("alert").first(), "no message about the date order").toBeVisible();
    await page.reload();
    const stored = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${t.id}`, await token())).json());
    expect(stored).toMatchObject({ startDate: "2026-11-10", dueDate: "2026-11-20" });
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("a malformed task link says the task was not found", async ({ page }) => {
  const p = await project();
  try {
    const own = await task(p.projectId, { title: "Своя" });
    await openBoard(page, own.key);
    await page.goto("/?task=" + encodeURIComponent("НЕ-ЗАДАЧА"));
    await expect(page.getByTestId("working-shell")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Задача" })).toContainText(/не найден/i, {
      timeout: 10000,
    });
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

async function readOnlyBoard(page: Page, title: string) {
  await expect(page.getByTestId("task-row").filter({ hasText: title })).toBeVisible();
  await expect(page.getByRole("button", { name: "Добавить задачу", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Прикрепить стикер/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Открыть задачу: " + title }).click();
  const panel = page.getByTestId("task-card-panel");
  await expect(panel).toBeVisible();
  const editable = await panel
    .locator(
      "input:not([type=hidden]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly]), select:not([disabled]), [contenteditable=true]",
    )
    .evaluateAll((els) =>
      els.map((e) => e.getAttribute("aria-label") ?? e.getAttribute("name") ?? e.tagName),
    );
  expect(editable, "editable controls in a read-only card").toEqual([]);
}

test("an archived project and a read-only member see the board and card without any way to change them", async ({
  page,
}) => {
  const archived = await project("Архивный " + randomUUID().slice(0, 4));
  // A member without create/edit/status/structure rights reads the whole project (a guest sees only
  // explicitly shared objects, so a guest is not the right read-only probe here).
  const guestOf = await scratchProject(
    [
      [
        FIXTURES.alice,
        "member",
        { denied: ["create", "edit_fields", "change_status", "manage_structure", "comment", "attach"] },
      ],
      [FIXTURES.bob, "manager"],
    ],
    undefined,
    db,
  );
  try {
    const t = await task(archived.projectId, { title: "Только чтение" });
    const jwt = await token();
    const version = (await db.query("SELECT version FROM projects WHERE id=$1", [archived.projectId])).rows[0]
      .version;
    expect(
      (
        await request(
          `/api/v1/projects/${archived.projectId}`,
          jwt,
          "PATCH",
          command({ archived: true }, version),
        )
      ).status,
    ).toBe(200);
    await openBoard(page, t.key);
    await readOnlyBoard(page, "Только чтение");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("project")).toBe(archived.projectId);
    await page.reload();
    await readOnlyBoard(page, "Только чтение");
    const bobTask = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          await token("bob"),
          "POST",
          command({ projectId: guestOf.projectId, title: "Гостю видно" }),
        )
      ).json(),
    );
    await page.goto("/?task=" + bobTask.key);
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await readOnlyBoard(page, "Гостю видно");
  } finally {
    await page.close();
    await dropScratchProject(archived.projectId, db);
    await dropScratchProject(guestOf.projectId, db);
  }
});

test("the priority filter «Без приоритета» shows only tasks without priority and clears back", async ({
  page,
}) => {
  const p = await project();
  try {
    const none = await task(p.projectId, { title: "Без флажка" });
    await task(p.projectId, { title: "Срочная", priority: "high" });
    await task(p.projectId, { title: "Обычная", priority: "medium" });
    await openBoard(page, none.key);
    const rows = page.getByTestId("task-row");
    await expect(rows).toHaveCount(3);
    await page.getByLabel("Фильтр по приоритету").selectOption("none");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Без флажка");
    await page.getByLabel("Фильтр по приоритету").selectOption("high");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Срочная");
    await page.getByLabel("Фильтр по приоритету").selectOption("");
    await expect(rows).toHaveCount(3);
    // «Средний» is a visible level now; «без приоритета» shows no chip.
    await expect(rows.filter({ hasText: "Обычная" })).toContainText("Средний");
    await expect(rows.filter({ hasText: "Без флажка" }).locator(".task-board-priority")).toHaveCount(0);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("Escape closes the card and returns focus to the card that opened it", async ({ page }) => {
  const p = await project();
  try {
    const t = await task(p.projectId, { title: "Фокус " + randomUUID().slice(0, 4) });
    await openBoard(page, t.key);
    const opener = page.getByRole("button", { name: "Открыть задачу: " + t.title });
    await opener.click();
    await expect(page.getByTestId("task-card-panel")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("task-card-panel")).toBeHidden();
    await expect(opener).toBeFocused();
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("moving a task to the trash from its card removes it from the board at once and restore brings it back", async ({
  page,
}) => {
  const p = await project();
  try {
    const keep = await task(p.projectId, { title: "Остаётся" });
    const t = await task(p.projectId, { title: "В корзину " + randomUUID().slice(0, 4) });
    await openBoard(page, keep.key);
    await page.getByRole("button", { name: "Открыть задачу: " + t.title }).click();
    const panel = page.getByTestId("task-card-panel");
    await panel.getByText("Настройки и история", { exact: true }).click();
    await panel.getByRole("button", { name: /В корзину с подзадачами/ }).click();
    await panel.getByRole("button", { name: "Подтвердить перемещение в корзину" }).click();
    await expect(page.getByTestId("task-row").filter({ hasText: t.title })).toHaveCount(0, {
      timeout: 10000,
    });
    if (await panel.isVisible())
      await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: "Настройки проекта и задачи" }).click();
    await page.getByRole("menuitem", { name: "Архив и корзина" }).click();
    const recovery = page.getByRole("dialog", { name: "Архив и корзина" });
    await recovery.getByRole("button", { name: "Корзина", exact: true }).click();
    await recovery.getByRole("button", { name: "Восстановить " + t.title }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("task-row").filter({ hasText: t.title })).toHaveCount(1, {
      timeout: 10000,
    });
    await page.reload();
    await expect(page.getByTestId("task-row").filter({ hasText: t.title })).toHaveCount(1);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("the link picker finds the oldest task of a project with 105 tasks by its key", async ({ page }) => {
  test.setTimeout(120000);
  const p = await project();
  try {
    const jwt = await token();
    const oldest = await task(p.projectId, { title: "Самая старая" });
    await db.query("UPDATE tasks SET created_at=now()-interval '1 day' WHERE id=$1", [oldest.id]);
    for (let start = 0; start < 105; start += 21)
      await Promise.all(
        Array.from({ length: 21 }, (_, i) =>
          request(
            "/api/v1/tasks",
            jwt,
            "POST",
            command({ projectId: p.projectId, title: `Новая ${start + i}` }),
          ),
        ),
      );
    const source = await task(p.projectId, { title: "Источник связи" });
    await page.goto("/?task=" + source.key);

    await signIn(page, "alice");
    const panel = page.getByTestId("task-card-panel");
    const links = panel.getByRole("region", { name: "Связи задачи" });
    await links.scrollIntoViewIfNeeded();
    const target = links.getByLabel("Цель связи");
    if (!(await target.isVisible())) await links.getByText("Новая связь").first().click();
    await links.getByLabel("Найти задачу по названию или номеру").fill(oldest.key);
    await expect(target.locator("option", { hasText: "Самая старая" })).toHaveCount(1);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("a fast double click on «Создать проект» makes one project", async ({ page }) => {
  const seed = await project();
  const name = "Один проект " + randomUUID().slice(0, 6);
  try {
    const t = await task(seed.projectId, { title: "Опора" });
    await openBoard(page, t.key);
    await page.getByRole("button", { name: "Новый проект" }).click();
    await page.getByRole("textbox", { name: "Название проекта" }).fill(name);
    await page.getByRole("button", { name: "Создать проект" }).dblclick();
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    const rows = await db.query("SELECT id FROM projects WHERE name=$1", [name]);
    expect(rows.rowCount).toBe(1);
  } finally {
    await page.close();
    const rows = await db.query<{ id: string }>("SELECT id FROM projects WHERE name=$1", [name]);
    for (const r of rows.rows) await dropScratchProject(r.id, db);
    await dropScratchProject(seed.projectId, db);
  }
});

test("pressing Ctrl+Enter twice sends one chat message", async ({ page }) => {
  const p = await project();
  try {
    const t = await task(p.projectId, { title: "Обсуждаем" });
    await page.goto("/?task=" + t.key);

    await signIn(page, "alice");
    const panel = page.getByTestId("task-card-panel");
    await panel.getByRole("button", { name: "Обсуждение", exact: true }).click();
    const box = panel.getByRole("textbox", { name: "Сообщение команде" });
    const text = "Одно сообщение " + randomUUID().slice(0, 6);
    await box.fill(text);
    await box.press("Control+Enter");
    await box.press("Control+Enter").catch(() => undefined);
    await expect(panel.getByText(text)).toHaveCount(1, { timeout: 10000 });
    await page.waitForTimeout(1000);
    const rows = await db.query("SELECT count(*)::int AS n FROM chat_messages WHERE task_id=$1 AND text=$2", [
      t.id,
      text,
    ]);
    expect(rows.rows[0].n).toBe(1);
    await expect(panel.getByText(text)).toHaveCount(1);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("clearing the title in the card cannot be saved and the stored title stays", async ({ page }) => {
  const p = await project();
  try {
    const t = await task(p.projectId, { title: "Нельзя пустое" });
    await openBoard(page, t.key);
    await page.getByRole("button", { name: "Открыть задачу: Нельзя пустое" }).click();
    const panel = page.getByTestId("task-card-panel");
    await panel.getByRole("textbox", { name: "Название задачи" }).fill("   ");
    await expect(panel.getByRole("alert").first()).toBeVisible();
    await page.reload();
    const stored = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${t.id}`, await token())).json());
    expect(stored.title).toBe("Нельзя пустое");
    await expect(page.getByTestId("task-row").filter({ hasText: "Нельзя пустое" })).toHaveCount(1);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("pressing Enter twice in «Добавить подзадачу» creates one subtask", async ({ page }) => {
  const p = await project();
  try {
    const parent = await task(p.projectId, { title: "Родитель" });
    await page.goto("/?task=" + parent.key);

    await signIn(page, "alice");
    const panel = page.getByTestId("task-card-panel");
    const box = panel.getByRole("textbox", { name: "Название подзадачи" });
    const title = "Дочь " + randomUUID().slice(0, 6);
    await box.fill(title);
    await box.press("Enter");
    await box.press("Enter").catch(() => undefined);
    await expect(panel.getByText(title).first()).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(1500);
    const rows = await db.query("SELECT count(*)::int AS n FROM tasks WHERE parent_id=$1 AND title=$2", [
      parent.id,
      title,
    ]);
    expect(rows.rows[0].n).toBe(1);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("a double click on «Создать доску» creates one board", async ({ page }) => {
  const p = await project();
  try {
    const t = await task(p.projectId, { title: "Опора" });
    await openBoard(page, t.key);
    await page.getByRole("button", { name: /^Доска - / }).click();
    await page.getByRole("menuitem", { name: "Управление досками" }).click();
    const dialog = page.getByRole("dialog", { name: "Управление досками" });
    const name = "Доска " + randomUUID().slice(0, 6);
    await dialog.getByRole("textbox", { name: "Название новой доски" }).fill(name);
    await dialog.getByRole("button", { name: "Создать доску" }).dblclick();
    await expect(dialog.getByRole("textbox", { name: `Название доски ${name}` }).first()).toBeVisible({
      timeout: 10000,
    });
    await page.waitForTimeout(1500);
    const rows = await db.query(
      "SELECT count(*)::int AS n FROM project_boards WHERE project_id=$1 AND name=$2",
      [p.projectId, name],
    );
    expect(rows.rows[0].n).toBe(1);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("a double click on «Создать страницу» creates one page", async ({ page }) => {
  const p = await project();
  const title = "Страница " + randomUUID().slice(0, 6);
  try {
    const t = await task(p.projectId, { title: "Опора" });
    await openBoard(page, t.key);
    await page.getByRole("button", { name: "База знаний" }).click();
    await page.getByRole("button", { name: "Новая страница" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Новая страница" });
    await dialog.getByRole("textbox", { name: "Название страницы" }).fill(title);
    await dialog.getByRole("button", { name: "Создать страницу" }).dblclick();
    await expect(dialog).toBeHidden({ timeout: 10000 });
    await page.waitForTimeout(1500);
    const rows = await db.query("SELECT count(*)::int AS n FROM pages WHERE title=$1", [title]);
    expect(rows.rows[0].n).toBe(1);
  } finally {
    await page.close();
    await db.query("DELETE FROM pages WHERE title=$1 AND project_id IS NULL", [title]).catch(() => undefined);
    await dropScratchProject(p.projectId, db);
  }
});

// A zone whose calendar date differs from UTC right now, so "today" mistakes become visible.
const farZone = new Date().getUTCHours() < 12 ? "Etc/GMT+12" : "Pacific/Kiritimati";
const dayIn = (zone: string) => new Date().toLocaleDateString("sv", { timeZone: zone });
test.describe("a person whose day differs from the server's", () => {
  test.use({ timezoneId: farZone });
  test("sees «today» by their own calendar on the board and in «Моя работа»", async ({ page }) => {
    const p = await project();
    try {
      const local = dayIn(farZone),
        server = dayIn("UTC");
      expect(local).not.toBe(server);
      const mine = await task(p.projectId, {
        title: "Мой сегодня",
        dueDate: local,
        assigneeIds: [FIXTURES.alice],
      });
      await task(p.projectId, { title: "Серверный сегодня", dueDate: server, assigneeIds: [FIXTURES.alice] });
      await openBoard(page, mine.key);
      await expect(
        page.getByTestId("task-row").filter({ hasText: "Мой сегодня" }).locator(".shell-task-due"),
      ).toHaveClass(/today/);
      const other = page
        .getByTestId("task-row")
        .filter({ hasText: "Серверный сегодня" })
        .locator(".shell-task-due");
      await expect(other).not.toHaveClass(/today/);
      if (server < local) await expect(other).toHaveClass(/overdue/);
      else await expect(other).not.toHaveClass(/overdue/);
      await page.getByRole("button", { name: "Моя работа" }).click();
      await page.getByLabel("Задачи моей работы").selectOption("today");
      await expect(page.getByText("Мой сегодня").first()).toBeVisible();
      await expect(page.getByText("Серверный сегодня")).toHaveCount(0);
    } finally {
      await page.close();
      await dropScratchProject(p.projectId, db);
    }
  });
});

test("edits saved in the card show on the board card without a reload", async ({ page }) => {
  const p = await project();
  try {
    const t = await task(p.projectId, { title: "Синхронно" });
    await openBoard(page, t.key);
    const row = page.getByTestId("task-row").filter({ hasText: "Синхронно" });
    await row.getByRole("button", { name: "Открыть задачу: Синхронно" }).click();
    const panel = page.getByTestId("task-card-panel");
    await panel.getByRole("button", { name: "Приоритет", exact: true }).click();
    await panel.getByRole("menuitemradio", { name: "Высокий", exact: true }).click();
    await panel.getByLabel("Срок задачи").fill("2030-05-17");
    await panel.getByRole("textbox", { name: "Название задачи" }).fill("Синхронно — новое");
    await expect(panel.getByText("Изменения сохранены", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    const updated = page.getByTestId("task-row").filter({ hasText: "Синхронно — новое" });
    await expect(updated).toHaveCount(1);
    await expect(updated).toContainText("Высокий");
    await expect(updated).toContainText("17 мая");
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("every board dialog fits a 390 px phone without sideways scrolling", async ({ page }) => {
  const p = await project();
  try {
    const t = await task(p.projectId, { title: "Телефон" });
    await openBoard(page, t.key);
    await page.setViewportSize({ width: 390, height: 844 });
    const problems: string[] = [];
    const check = async (name: string) => {
      const dialog = page.getByRole("dialog").last();
      await expect(dialog, name).toBeVisible();
      const box = (await dialog.boundingBox())!;
      if (box.x < -1 || box.x + box.width > 391)
        problems.push(`${name}: dialog ${Math.round(box.x)}..${Math.round(box.x + box.width)}`);
      if (!(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)))
        problems.push(`${name}: page scrolls sideways`);
      const inner = await dialog.evaluate((e) => e.scrollWidth - e.clientWidth);
      if (inner > 1) problems.push(`${name}: dialog content ${inner}px wider than the dialog`);
      await page.screenshot({ path: `.local/evidence/qa-mobile-${name}.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    };
    await page.getByRole("button", { name: "Добавить задачу", exact: true }).first().click();
    await check("new-task");
    const tools = page.getByRole("button", { name: "Настройки проекта и задачи" });
    for (const [item, name] of [
      ["Управление досками", "boards"],
      ["Поля и стикеры", "fields"],
      ["Архив и корзина", "recovery"],
    ] as const) {
      await tools.scrollIntoViewIfNeeded();
      await tools.click();
      await page.getByRole("menuitem", { name: item }).click();
      await check(name);
    }
    const invite = page.getByRole("button", { name: "Пригласить" });
    if (await invite.isVisible()) {
      await invite.click();
      await check("invite");
    }
    await page.keyboard.press("Control+k");
    await check("palette");
    expect(problems).toEqual([]);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});

test("opening a task of another project from search or a link switches to that project", async ({ page }) => {
  const a = await project("Проект А " + randomUUID().slice(0, 4));
  const b = await project("Проект Б " + randomUUID().slice(0, 4));
  try {
    const nameA = (await db.query("SELECT name FROM projects WHERE id=$1", [a.projectId])).rows[0]
      .name as string;
    const nameB = (await db.query("SELECT name FROM projects WHERE id=$1", [b.projectId])).rows[0]
      .name as string;
    const inA = await task(a.projectId, { title: "Задача А" });
    const marker = "Искомая " + randomUUID().slice(0, 6);
    const inB = await task(b.projectId, { title: marker });
    await openBoard(page, inA.key);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(nameA);
    // From search.
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog").getByRole("combobox").fill(marker);
    await page.getByRole("dialog").getByText(marker).first().click();
    await expect(page.getByTestId("task-card-panel")).toContainText(inB.key);
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await expect(
      page.getByRole("heading", { level: 1 }),
      "search kept the old project behind the card",
    ).toHaveText(nameB);
    // From a link, while project A is open again.
    await page.locator(".project-nav").getByRole("button", { name: nameA }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(nameA);
    await expect(page.getByTestId("task-row").filter({ hasText: inA.title })).toBeVisible();
    const unrelated: string[] = [];
    const wrong = "/api/v1/projects/" + a.projectId;
    page.on("request", (req) => {
      const path = new URL(req.url()).pathname;
      if (path === wrong + "/boards" || path === wrong + "/members") unrelated.push(path);
      if (
        req.method() === "POST" &&
        path === "/api/v1/me/personal" &&
        req.postDataJSON()?.payload?.id === a.projectId
      )
        unrelated.push("recent");
    });
    // Hold the response until the shelf is ready. A fast close must never
    // silently select the previous project while the destination is unknown.
    let release!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const path = "**/api/v1/tasks/" + inB.key;
    let reads = 0;
    await page.route(path, async (route) => {
      reads++;
      await responseGate;
      await route.continue();
    });
    try {
      await page.goto("/?task=" + inB.key);
      await expect(page.getByText("Открываем карточку…", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Закрыть задачу", exact: true })).toBeHidden();
      expect(unrelated).toEqual([]);
    } finally {
      release();
    }
    await expect(page.getByTestId("task-card-panel")).toContainText(inB.key);
    expect(reads).toBe(1);
    await page.unroute(path);
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await expect(
      page.getByRole("heading", { level: 1 }),
      "a link kept the old project behind the card",
    ).toHaveText(nameB);
    expect(unrelated).toEqual([]);
  } finally {
    await page.close();
    await dropScratchProject(a.projectId, db);
    await dropScratchProject(b.projectId, db);
  }
});
