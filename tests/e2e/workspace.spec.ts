import { openFixturePage } from "../open-page.js";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signIn } from "../sign-in.js";
import { Pool } from "pg";
import { scratchProject, dropScratchProject, FIXTURES } from "../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
async function login(page: Page, username = "alice", url = "/") {
  await page.goto(url);

  await signIn(page, username);
  await expect(page.getByTestId("working-shell")).toBeVisible();
}
test("OIDC login, task creation and a second browser receive the same committed task", async ({
  browser,
}) => {
  const first = await browser.newContext(),
    second = await browser.newContext();
  const a = await first.newPage(),
    b = await second.newPage();
  try {
    // Both users may have other, differently ordered projects on their shelves.
    const board = `/?project=${FIXTURES.project}&view=board`;
    await Promise.all([login(a, "alice", board), login(b, "bob", board)]);
    await expect(b.getByRole("heading", { name: "Запуск ПОЛКИ", exact: true })).toBeVisible();
    const title = "Браузер " + randomUUID();
    await a.getByRole("button", { name: "Новая задача", exact: true }).click();
    await a.getByRole("textbox", { name: "Название новой задачи" }).fill(title);
    await a.getByRole("button", { name: "Добавить задачу" }).click();
    const row = b.getByTestId("task-row").filter({ hasText: title });
    await expect(row).toBeVisible();
    await b.getByRole("button", { name: "Список", exact: true }).click();
    await a.getByRole("button", { name: "Список", exact: true }).click();
    await row.getByRole("combobox", { name: `Статус задачи ${title}`, exact: true }).selectOption("done");
    await expect(
      a
        .getByTestId("task-row")
        .filter({ hasText: title })
        .getByRole("combobox", { name: `Статус задачи ${title}`, exact: true }),
    ).toHaveValue("done");
  } finally {
    await first.close();
    await second.close();
  }
});
test("two real rich-text editors converge and show durable acknowledgement", async ({ browser }) => {
  const first = await browser.newContext(),
    second = await browser.newContext();
  const a = await first.newPage(),
    b = await second.newPage();
  try {
    await Promise.all([login(a), login(b, "bob")]);
    await Promise.all([openFixturePage(a), openFixturePage(b)]);
    await expect(
      a.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
    ).toHaveText("Сохранено");
    const marker = "Общий контекст " + randomUUID();
    const content = a.getByRole("textbox", { name: "Содержимое документа" });
    await content.fill(marker);
    await expect(b.getByRole("textbox", { name: "Содержимое документа" })).toContainText(marker);
    await expect(
      a.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
    ).toHaveText("Сохранено");
  } finally {
    await first.close();
    await second.close();
  }
});
test("real 10 000 task Gantt uses bounded hundred-row pages and can find the last task", async ({ page }) => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  try {
    const name = "Большой план " + randomUUID().slice(0, 8);
    await db.query("UPDATE projects SET name=$2 WHERE id=$1", [p.projectId, name]);
    await db.query(
      "INSERT INTO tasks(id,project_id,organization_id,title,due_date,created_by) SELECT gen_random_uuid(),$1,$2,'Проверка строки '||n,DATE '2026-10-12',$3 FROM generate_series(1,10000) n",
      [p.projectId, FIXTURES.organization, FIXTURES.alice],
    );
    await login(page);
    await page
      .getByRole("navigation", { name: "Проекты на полке" })
      .getByRole("button", { name, exact: true })
      .click();
    await page.getByRole("button", { name: "Гантт", exact: true }).click();
    const gantt = page.getByLabel("Гантт задач");
    await expect(gantt.getByText("100 из 10000 задач", { exact: true })).toBeVisible();
    await expect(gantt.locator(".gantt-row")).toHaveCount(100);
    await gantt.getByRole("button", { name: "Следующие 100 задач" }).click();
    await expect(gantt.locator(".gantt-row")).toHaveCount(100);
    await page.getByRole("textbox", { name: "Поиск задач проекта" }).fill("Проверка строки 10000");
    await expect(gantt.getByText("1 задача", { exact: true })).toBeVisible();
    await expect(gantt.getByRole("button", { name: "Проверка строки 10000", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Прототип плана", exact: true })).toHaveCount(0);
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});
test("archive separates projects from the active shelf, preserves deep links and lets a manager restore", async ({
  browser,
}) => {
  const { projectId } = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    db,
  );
  const name = "Тест " + projectId;
  const manager = await browser.newPage();
  const member = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const shelf = manager.getByRole("navigation", { name: "Проекты на полке" });
  try {
    await login(manager);
    await shelf.getByRole("button", { name, exact: true }).click();
    await expect(manager).toHaveURL(new RegExp(projectId));
    const url = manager.url();
    await manager.getByRole("button", { name: "Настройки проекта и задачи" }).click();
    await manager.getByRole("menuitem", { name: "Переместить проект в архив…" }).click();
    const confirm = manager.getByRole("dialog", { name: "Переместить проект в архив?" });
    await confirm.getByRole("button", { name: "Отмена" }).click();
    await expect(shelf.getByRole("button", { name, exact: true })).toBeVisible();
    await manager.getByRole("button", { name: "Настройки проекта и задачи" }).click();
    await manager.getByRole("menuitem", { name: "Переместить проект в архив…" }).click();
    await confirm.getByRole("button", { name: "Переместить в архив", exact: true }).click();
    await expect(manager.getByRole("heading", { name: "Архив проектов" })).toBeVisible();
    await expect(shelf.getByRole("button", { name, exact: true })).toHaveCount(0);
    const archives = manager.getByRole("list", { name: "Архивные проекты" });
    await archives.getByRole("link", { name, exact: true }).click();
    await expect(manager.getByRole("heading", { name, exact: true })).toBeVisible();
    await manager.goto(url);
    await expect(manager.getByText("В архиве", { exact: true })).toBeVisible();
    await login(member, "bob");
    await member.getByRole("button", { name: "Открыть навигацию" }).click();
    const drawer = member.getByRole("dialog", { name: "Навигация", exact: true });
    await expect(drawer.getByRole("button", { name, exact: true })).toHaveCount(0);
    await drawer.getByRole("button", { name: "Архив проектов", exact: true }).click();
    await member.getByRole("link", { name, exact: true }).click();
    await expect(member.getByText("В архиве", { exact: true })).toBeVisible();
    await expect(member.getByRole("button", { name: "Восстановить проект" })).toHaveCount(0);
    await manager.getByRole("button", { name: "Восстановить проект" }).click();
    await manager
      .getByRole("dialog", { name: "Восстановить проект?" })
      .getByRole("button", { name: "Восстановить", exact: true })
      .click();
    await expect(shelf.getByRole("button", { name, exact: true })).toBeVisible();
    await manager.reload();
    await expect(manager.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(manager.getByText("В архиве", { exact: true })).toHaveCount(0);
    await manager.goto("/?section=project-archive");
    await expect(manager.getByRole("heading", { name: "Архив проектов" })).toBeVisible();
    await expect(manager.getByRole("link", { name, exact: true })).toHaveCount(0);
  } finally {
    await Promise.all([manager.close(), member.close()]);
    await dropScratchProject(projectId, db);
  }
});
test("workspace fits desktop and a narrow viewport", async ({ page }) => {
  await login(page);
  await page.screenshot({ path: ".local/evidence/workspace-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const size = await page.evaluate(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(size.document).toBeLessThanOrEqual(size.viewport);
  await page.screenshot({ path: ".local/evidence/workspace-mobile.png", fullPage: true });
});
