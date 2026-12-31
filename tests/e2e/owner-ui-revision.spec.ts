import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema, FieldDefinitionSchema, BoardResultSchema } from "@polka/contracts";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
test("owner revision: hover stickers save/retry canonically; numeric Gantt, child navigation and settings stay usable", async ({
  page,
}) => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    await db.query("UPDATE projects SET name='Продукт — проверка дизайна' WHERE id=$1", [p.projectId]);
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: p.projectId, title: "Главная задача" }),
        )
      ).json(),
    );
    const boardResponse = await request(
      `/api/v1/projects/${p.projectId}/board-commands`,
      jwt,
      "POST",
      command({ action: "createBoard", name: "Подзадачи" }),
    );
    expect(boardResponse.status).toBe(200);
    const other = BoardResultSchema.parse(await boardResponse.json());
    const child = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({
            projectId: p.projectId,
            boardId: other.boardId,
            parentId: task.id,
            title: "Работа по дизайну",
          }),
        )
      ).json(),
    );
    // Keep an existing optional text value visible and editable, even though new default fields are lean.
    const field = FieldDefinitionSchema.parse(
      await (
        await request(
          `/api/v1/projects/${p.projectId}/fields`,
          jwt,
          "POST",
          command({ name: "Комментарий команды", type: "text", showOnCard: true }),
        )
      ).json(),
    );
    await page.goto("/?task=" + task.key);

    await signIn(page, "alice");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    const row = page.getByTestId("task-row").filter({ hasText: "Главная задача" });
    await row.hover();
    const plus = row.getByRole("button", { name: "Прикрепить стикер: Главная задача", exact: true });
    await expect(plus).toBeVisible();
    // The button fades in over 140ms; poll so the first animation frame does not read as hidden.
    await expect.poll(() => plus.evaluate((e) => Number(getComputedStyle(e).opacity))).toBeGreaterThan(0);
    await plus.click();
    await page.getByRole("menuitem", { name: "Приоритет", exact: true }).click();
    let dialog = page.getByRole("dialog", { name: "Приоритет", exact: true });
    await dialog.getByRole("radio", { name: "Высокий", exact: true }).check();
    const ids: string[] = [];
    let abort = true;
    await page.route(`**/api/v1/tasks/${task.id}`, async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      ids.push(route.request().postDataJSON().commandId);
      if (abort) {
        abort = false;
        return route.abort("failed");
      }
      return route.continue();
    });
    await dialog.getByRole("button", { name: "Сохранить стикер" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await dialog.getByRole("button", { name: "Повторить сохранение" }).click();
    await expect(dialog).toHaveCount(0);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    await page.unroute(`**/api/v1/tasks/${task.id}`);
    await expect(row.getByText("Высокий", { exact: true })).toBeVisible();
    await plus.click();
    await page.getByRole("menuitem", { name: "Срок", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Срок", exact: true });
    await dialog.getByLabel("Срок задачи").fill("2026-12-30");
    await dialog.getByRole("button", { name: "Сохранить стикер" }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole("button", { name: "Открыть задачу: Главная задача", exact: true }).click();
    const panel = page.getByTestId("task-card-panel");
    await expect(
      panel.getByText(
        "Получают уведомления об изменениях и обсуждении. Наблюдение не расширяет доступ к задаче.",
      ),
    ).toBeVisible();
    await panel.getByText("Настройки и история", { exact: true }).click();
    await expect(panel.getByRole("region", { name: "Настройки задачи" })).toBeVisible();
    await expect(panel.getByRole("region", { name: "Архив и удаление" })).toBeVisible();
    await panel.getByRole("region", { name: "Архив и удаление" }).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: ".local/evidence/owner-settings-desktop.png",
      fullPage: true,
      animations: "disabled",
    });
    await panel.getByRole("button", { name: "Открыть подзадачу: Работа по дизайну", exact: true }).click();
    await expect(panel.getByRole("textbox", { name: "Название задачи" })).toHaveValue(child.title);
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Доска - / })).toContainText("Основная");
    await page.getByRole("button", { name: "Гантт", exact: true }).click();
    const gantt = page.getByLabel("Гантт задач");
    await gantt.getByLabel("Начало шкалы Гантта").fill("2026-12-30");
    await gantt.getByRole("button", { name: "Дни", exact: true }).click();
    // At day zoom, months are grouped above numeric ticks, including across a year boundary.
    const months = gantt.locator(".gantt-scale-month");
    await expect(months.nth(0)).toContainText(/декабрь 2026/i);
    await expect(months.nth(1)).toContainText(/январь 2027/i);
    const ticks = gantt.locator(".gantt-scale-tick");
    await expect(ticks.nth(0)).toHaveText("30");
    await expect(ticks.nth(1)).toHaveText("31");
    await expect(ticks.nth(2)).toHaveText("01");
    await page.getByRole("button", { name: /^Доска - / }).click();
    await page.getByRole("menuitem", { name: "Управление досками" }).click();
    dialog = page.getByRole("dialog", { name: "Управление досками", exact: true });
    await expect(dialog).toBeVisible();
    expect((await dialog.boundingBox())!.width).toBeGreaterThan(900);
    await page.screenshot({ path: ".local/evidence/owner-board-manager-desktop.png", fullPage: true });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Доска - / }).click();
    await page.keyboard.press("Escape");
    await row.hover();
    await plus.click();
    await page.screenshot({ path: ".local/evidence/owner-quick-stickers-desktop.png", fullPage: true });
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await plus.focus();
    await plus.click();
    await page.getByRole("menuitem", { name: "Комментарий команды", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Комментарий команды", exact: true });
    await dialog.getByLabel("Комментарий команды").fill("Опциональный стикер сохранён");
    await dialog.getByRole("button", { name: "Сохранить стикер" }).click();
    await expect(dialog).toHaveCount(0);
    const updated = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${task.id}`, jwt)).json());
    expect(updated.fields?.find((f) => f.fieldId === field.id)?.value).toBe("Опциональный стикер сохранён");
    await page.screenshot({ path: ".local/evidence/owner-stickers-mobile.png", fullPage: true });
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});
