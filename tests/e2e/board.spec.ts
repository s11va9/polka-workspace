import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
test("real board menus, canonical DnD, keyboard move, columns and concept density survive reload", async ({
  page,
}) => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  const jwt = await token();
  await db.query("UPDATE projects SET name=$2 WHERE id=$1", [p.projectId, "Продукт · UI"]);
  const title = "Дизайн главной страницы " + randomUUID().slice(0, 4);
  let task = TaskCardSchema.parse(
    await (await request("/api/v1/tasks", jwt, "POST", command({ projectId: p.projectId, title }))).json(),
  );
  await request(
    `/api/v1/tasks/${task.id}/checklist`,
    jwt,
    "POST",
    command({ action: "add", text: "Подготовить концепцию" }, task.version),
  );
  task = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${task.id}`, jwt)).json());
  try {
    await page.goto("/?task=" + task.key);

    await signIn(page, "alice");
    await expect(page.getByTestId("task-card-panel")).toBeVisible();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    const tab = page.getByTestId("working-board-tab");
    await expect(tab).toBeEnabled();
    await expect(tab).toContainText("Основная");
    await page.mouse.move(0, 0);
    await tab.hover();
    await expect(page.getByRole("menu", { name: /^Доска - / })).toBeVisible();
    const currentBoard = page.getByRole("menuitemradio", { name: "Основная", checked: true });
    const count = currentBoard.locator("small");
    const mark = currentBoard.locator('[data-slot="dropdown-menu-radio-item-indicator"] svg');
    await expect(count).toHaveText(/^\d+$/);
    await expect(mark).toBeVisible();
    const [countBox, markBox] = await Promise.all([count.boundingBox(), mark.boundingBox()]);
    expect(markBox!.x - (countBox!.x + countBox!.width)).toBeGreaterThanOrEqual(6);
    await page.getByRole("menuitem", { name: "Управление досками" }).click();
    const management = page.getByRole("dialog", { name: "Управление досками" });
    await management.getByRole("textbox", { name: "Название новой доски" }).fill("Фронт");
    await management.getByRole("button", { name: "Создать доску", exact: true }).click();
    await expect(tab).toContainText("Фронт");
    await management.getByRole("button", { name: "Цвет новой колонки" }).click();
    await management.getByRole("menuitemradio", { name: "Розовый" }).click();
    await management.getByRole("textbox", { name: "Название новой колонки" }).fill("Ожидает ответа");
    await management.getByRole("button", { name: "Создать колонку", exact: true }).click();
    await expect(
      management.getByRole("textbox", { name: "Название колонки Ожидает ответа", exact: true }),
    ).toBeVisible();
    await expect(management.getByRole("button", { name: "Цвет колонки Ожидает ответа" })).toHaveAttribute(
      "title",
      /Розовый/,
    );
    await page.keyboard.press("Escape");
    await tab.press("ArrowDown");
    await page.getByRole("menuitemradio", { name: "Основная", exact: true }).click();
    const card = page.getByTestId("task-row").filter({ hasText: title });
    await card.dragTo(page.getByRole("region", { name: "Колонка В работе", exact: true }));
    await expect(page.getByRole("region", { name: "Колонка В работе", exact: true })).toContainText(title);
    await page.reload();
    await expect(page.getByRole("region", { name: "Колонка В работе", exact: true })).toContainText(title);
    await card.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Перенести…", exact: true }).click();
    const move = page.getByRole("dialog", { name: "Перенести задачу" });
    await move.getByRole("combobox", { name: "Доска назначения" }).selectOption({ label: "Фронт" });
    await move
      .getByRole("combobox", { name: "Колонка назначения" })
      .selectOption({ label: "Ожидает ответа" });
    await move.getByRole("button", { name: "Перенести", exact: true }).click();
    await expect(move).toBeHidden();
    await tab.press("ArrowDown");
    await page.getByRole("menuitemradio", { name: "Фронт", exact: true }).click();
    await expect(page.getByRole("region", { name: "Колонка Ожидает ответа", exact: true })).toContainText(
      title,
    );
    await expect(card).not.toContainText(task.key);
    await card.getByRole("button", { name: `Открыть задачу: ${title}` }).click();
    await expect(page.getByTestId("task-card-panel")).toContainText(task.key);
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page
      .getByRole("region", { name: "Колонка Идеи", exact: true })
      .getByRole("button", { name: "Добавить задачу", exact: true })
      .click();
    const create = page.getByRole("dialog", { name: "Новая задача" });
    await create.getByRole("textbox", { name: "Название новой задачи" }).fill("Новый лендинг");
    await create.getByRole("button", { name: "Добавить задачу", exact: true }).click();
    await expect(create).toBeHidden();
    await expect(page.getByRole("region", { name: "Колонка Идеи", exact: true })).toContainText(
      "Новый лендинг",
    );
    // Synthetic fixtures only in the disposable check DB; no demo tasks enter the LAN database.
    const columns = (
      await (
        await request(
          `/api/v1/boards/${(await db.query<{ id: string }>("SELECT id FROM project_boards WHERE project_id=$1 AND name='Основная'", [p.projectId])).rows[0]!.id}`,
          jwt,
        )
      ).json()
    ).columns as { id: string; state: string }[];
    const names = [
      ["Новый лендинг", "Интеграция с Notion", "Мобильное приложение"],
      ["Дизайн главной страницы", "API для команды", "Онбординг пользователей"],
      ["Система уведомлений", "Аналитика для команды", "Экспорт в CSV"],
      ["Авторизация через SSO", "Базовая доска задач", "Приглашение в команду", "Общие принципы продукта"],
    ];
    for (const [ci, col] of columns.entries())
      for (const [i, title] of names[ci]!.entries()) {
        const id = randomUUID();
        await db.query(
          "INSERT INTO tasks(id,organization_id,project_id,title,status,column_id,priority,due_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [
            id,
            FIXTURES.organization,
            p.projectId,
            title,
            col.state,
            col.id,
            i === 0 ? "high" : "medium",
            `2026-10-${String(15 + i).padStart(2, "0")}`,
            FIXTURES.alice,
          ],
        );
        await db.query("INSERT INTO task_assignees(task_id,user_id) VALUES($1,$2)", [id, FIXTURES.alice]);
        for (let j = 0; j < 4; j++)
          await db.query(
            "INSERT INTO task_checklist_items(id,task_id,text,position,done) VALUES($1,$2,$3,$4,$5)",
            [
              randomUUID(),
              id,
              ["Подобрать референсы", "Подготовить варианты", "Согласовать с командой", "Передать результат"][
                j
              ],
              j,
              col.state === "done" || j < i,
            ],
          );
      }
    await tab.press("ArrowDown");
    await page.getByRole("menuitemradio", { name: "Основная", exact: true }).click();
    await page.reload();
    await expect(page.getByTestId("task-row")).toHaveCount(13);
    await page.setViewportSize({ width: 1440, height: 900 });
    const width = (await page.getByRole("region", { name: "Колонка Идеи", exact: true }).boundingBox())!
      .width;
    expect(width).toBe(260);
    const colors = await page
      .locator(".shell-column")
      .evaluateAll((cols) => cols.map((el) => getComputedStyle(el).backgroundColor));
    expect(new Set(colors).size).toBe(4);
    expect(await page.locator(".project-nav").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
      true,
    );
    expect(await page.getByRole("button", { name: "Поля и стикеры", exact: true }).isVisible()).toBe(false);
    expect(
      await page
        .locator(".project-nav button")
        .evaluateAll((buttons) =>
          buttons.every(
            (el, i) => !i || el.getBoundingClientRect().top >= buttons[i - 1]!.getBoundingClientRect().bottom,
          ),
        ),
    ).toBe(true);
    await page.screenshot({ path: ".local/evidence/S03-board-desktop.png", fullPage: true });
    await page.getByRole("button", { name: "Сменить тему" }).click();
    await page.screenshot({ path: ".local/evidence/S03-board-dark.png", fullPage: true });
    await page.getByRole("button", { name: "Сменить тему" }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: ".local/evidence/S03-board-mobile.png", fullPage: true });
    await page.goto("/concept");
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole("heading", { name: "Продукт", exact: true })).toBeVisible();
    await page.screenshot({ path: ".local/evidence/S03-concept-reference.png", fullPage: true });
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});
