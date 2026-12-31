import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { scratchProject, dropScratchProject, FIXTURES, request, token } from "../helpers.js";
import { signIn } from "../sign-in.js";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => pool.end());
test("long board keeps controls in view, independently scrolls columns and preserves filtered/mobile access", async ({
  page,
}) => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool),
    jwt = await token();
  const projectName = "Продукт · запуск";
  try {
    await pool.query("UPDATE projects SET name=$2 WHERE id=$1", [f.projectId, projectName]);
    for (let i = 0; i < 24; i++) {
      const r = await request("/api/v1/tasks", jwt, "POST", {
        commandId: crypto.randomUUID(),
        payload: {
          projectId: f.projectId,
          title: `План запуска ${i}: подготовить понятный результат для команды`,
        },
      });
      expect(r.status).toBe(201);
    }
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: projectName, exact: true }).click();
    // Column names belong to the fixture, rather than the approved concept's demonstration data.
    const board = page.getByLabel("Доска задач", { exact: true });
    await expect(board).toBeVisible();
    const tasks = board.locator(".board-column-tasks").first();
    await expect(tasks.getByRole("button", { name: /Открыть задачу: План запуска 0:/ })).toBeVisible();
    expect(await tasks.evaluate((el) => el.scrollHeight > el.clientHeight + 200)).toBe(true);
    const header = board.locator(".board-column-heading").first();
    const add = header.getByRole("button", { name: "Добавить задачу", exact: true });
    const addBox = (await add.boundingBox())!;
    expect(addBox.width).toBeLessThan(48);
    expect(addBox.height).toBeGreaterThanOrEqual(24);
    await expect(header.locator(".board-column-count")).toHaveText("24");
    const empty = board.locator(".shell-column").filter({ hasText: "Задач пока нет" }).first();
    expect((await empty.locator(".board-column-tasks").boundingBox())!.height).toBeGreaterThan(60);
    const before = (await header.boundingBox())!;
    await tasks.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    expect((await header.boundingBox())!.y).toBe(before.y);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
    await expect(page.getByRole("button", { name: "Прототип плана", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Приглашения", exact: true })).toBeVisible();
    await tasks.evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.screenshot({
      animations: "disabled",
      path: ".local/evidence/F-008-board-scroll-desktop.png",
      fullPage: true,
    });
    await page.getByRole("textbox", { name: "Поиск задач проекта" }).fill("План запуска 0:");
    await expect(board.getByRole("button", { name: /Открыть задачу: План запуска 0:/ })).toBeVisible();
    await expect(board.getByRole("button", { name: /Открыть задачу: План запуска 1:/ })).toHaveCount(0);
    await page.getByRole("textbox", { name: "Поиск задач проекта" }).fill("");
    await page.getByRole("button", { name: "Сменить тему" }).click();
    await page.screenshot({
      animations: "disabled",
      path: ".local/evidence/F-008-board-scroll-dark.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    // Two touch-sized rows keep search and reset visible while the filter strip scrolls.
    expect((await page.locator(".shell-task-toolbar").boundingBox())!.height).toBeLessThan(100);
    await expect(board.locator(".shell-task-card").first()).toBeInViewport();
    await expect(board.locator(".shell-task-card").nth(1)).toBeInViewport();
    expect((await page.locator(".shell-view-tabs").boundingBox())!.height).toBeLessThan(65);
    await expect(board.locator(".shell-column-add").first()).toBeVisible();
    await board.locator(".shell-column-add").first().click();
    await expect(page.getByRole("dialog", { name: "Новая задача", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Закрыть создание задачи" }).click();
    await expect(page.getByRole("dialog", { name: "Новая задача", exact: true })).toBeHidden();
    await page.screenshot({
      animations: "disabled",
      path: ".local/evidence/F-008-board-scroll-mobile.png",
      fullPage: true,
    });
    for (const viewport of [
      { width: 844, height: 390 },
      { width: 640, height: 360 },
    ]) {
      await page.setViewportSize(viewport);
      const title = tasks.getByRole("button", { name: /Открыть задачу: План запуска 0:/ });
      await title.scrollIntoViewIfNeeded();
      expect((await tasks.boundingBox())!.height).toBeGreaterThan(40);
      await title.click();
      await expect(page.getByLabel("Название задачи", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    }
  } finally {
    await dropScratchProject(f.projectId, pool);
  }
});
