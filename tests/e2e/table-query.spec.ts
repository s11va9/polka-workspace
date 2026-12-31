import { test, expect, type Page } from "@playwright/test";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
async function login(page: Page, taskKey: string) {
  await page.goto("/?task=" + taskKey);

  await signIn(page, "alice");
  await expect(page.getByTestId("task-card-panel")).toBeVisible();
  await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
}
async function make(p: string, jwt: string, title: string, payload: object = {}) {
  return TaskCardSchema.parse(
    await (await request("/api/v1/tasks", jwt, "POST", command({ projectId: p, title, ...payload }))).json(),
  );
}
test("table keeps rejected text and compares an updated title before reapplying", async ({ page }) => {
  const project = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  const jwt = await token();
  try {
    const task = await make(project.projectId, jwt, "Черновик таблицы");
    await login(page, task.key);
    await page.getByRole("button", { name: "Список", exact: true }).click();
    const row = page.locator(`[data-task-id="${task.id}"]`).filter({ has: page.locator(".table-title") });
    await row.getByRole("button", { name: "Название задачи Черновик таблицы" }).click();
    const input = row.getByRole("textbox", { name: /^Название задачи/ });
    await input.fill("");
    await input.press("Enter");
    await expect(row.getByRole("button", { name: "Отменить ввод" })).toBeVisible();
    await expect(input).toHaveValue("");
    await input.fill("Моё название");
    expect(
      (
        await request(
          `/api/v1/tasks/${task.id}`,
          jwt,
          "PATCH",
          command({ title: "Серверное название" }, task.version),
        )
      ).status,
    ).toBe(200);
    await input.press("Tab");
    await expect(row.getByText("На сервере · Серверное название")).toBeVisible();
    await expect(input).toHaveValue("Моё название");
    await row.getByRole("button", { name: "Применить мой ввод" }).click();
    await expect(row.getByRole("button", { name: "Название задачи Моё название" })).toBeVisible();
  } finally {
    await dropScratchProject(project.projectId, db);
  }
});
test("table inline edit, canonical subtask expansion, safe bulk, local filters and personal work", async ({
  page,
}) => {
  const p = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
      ],
      undefined,
      db,
    ),
    jwt = await token();
  try {
    await db.query("UPDATE projects SET name=$2 WHERE id=$1", [p.projectId, "Команда продукта"]);
    const parent = await make(p.projectId, jwt, "Дизайн главной страницы", {
        assigneeIds: [FIXTURES.alice],
        dueDate: "2026-10-20",
      }),
      other = await make(p.projectId, jwt, "Система уведомлений", {
        assigneeIds: [FIXTURES.alice],
        dueDate: "2026-10-21",
      });
    await make(p.projectId, jwt, "Подобрать референсы", { parentId: parent.id });
    await make(p.projectId, jwt, "Подготовить результат", { parentId: parent.id });
    await login(page, parent.key);
    await page.getByRole("button", { name: "Список", exact: true }).click();
    const table = page.getByRole("region", { name: "Таблица задач" });
    const row = table.locator(`[data-task-id="${parent.id}"]`),
      row2 = table.locator(`[data-task-id="${other.id}"]`);
    await row.getByRole("button", { name: "Подзадачи Дизайн главной страницы: 0/2", exact: true }).click();
    await expect(
      table.getByRole("button", { name: "Открыть подзадачу: Подобрать референсы", exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("task-card-panel")).toHaveCount(0);
    await row.getByRole("button", { name: "Название задачи Дизайн главной страницы", exact: true }).click();
    const input = row.getByRole("textbox", { name: "Название задачи Дизайн главной страницы" });
    await input.fill("Дизайн главной страницы — финал");
    await input.press("Enter");
    await expect(row).toContainText("Дизайн главной страницы — финал");
    const current = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${parent.id}`, jwt)).json());
    expect(current.title).toBe("Дизайн главной страницы — финал");
    await row.getByRole("checkbox", { name: "Выбрать Дизайн главной страницы — финал", exact: true }).check();
    await row2.getByRole("checkbox", { name: "Выбрать Система уведомлений", exact: true }).check();
    const bulk = page.getByLabel("Массовое изменение");
    await bulk.getByRole("combobox", { name: "Поле массового изменения" }).selectOption("priority");
    await bulk.getByRole("button", { name: "Значение массового изменения" }).click();
    await page.getByRole("menuitemradio", { name: "Высокий" }).click();
    await bulk.getByRole("button", { name: "Применить", exact: true }).click();
    await expect(table).toContainText("Изменено 2 из 2");
    await page.getByRole("combobox", { name: "Фильтр по приоритету" }).selectOption("high");
    await expect(table.getByTestId("task-row")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Сохранённые фильтры" })).toHaveCount(0);
    await row
      .getByRole("button", { name: "Открыть задачу: Дизайн главной страницы — финал", exact: true })
      .click();
    const panel = page.getByTestId("task-card-panel");
    await panel.getByRole("button", { name: "Добавить в избранное", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Убрать из избранного", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: "Моя работа", exact: true }).click();
    await expect(page.getByRole("region", { name: "Моя работа" })).toContainText(
      "Дизайн главной страницы — финал",
    );
    await page.getByRole("button", { name: "Избранное", exact: true }).click();
    await expect(page.getByRole("region", { name: "Избранное и недавние" })).toContainText(
      "Дизайн главной страницы — финал",
    );
    await page
      .getByRole("navigation", { name: "Проекты на полке" })
      .getByRole("button", { name: /Команда продукта/ })
      .click();
    await page.getByRole("button", { name: "Список", exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Фильтр по приоритету" })).toHaveValue("high");
    await page.getByRole("button", { name: "Сбросить фильтры", exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Фильтр по приоритету" })).toHaveValue("");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: ".local/evidence/S03-table-desktop.png", fullPage: true });
    await page.getByRole("button", { name: "Сменить тему" }).click();
    await page.screenshot({ path: ".local/evidence/S03-table-dark.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: ".local/evidence/S03-table-mobile.png", fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(
      true,
    );
  } finally {
    await dropScratchProject(p.projectId, db);
  }
});
test("board filtering searches tasks beyond its first fifty cards", async ({ page }) => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    const open = await make(p.projectId, jwt, "Открывающая задача");
    for (let i = 0; i < 105; i++)
      await db.query(
        "INSERT INTO tasks(id,organization_id,project_id,title,created_by) VALUES($1,$2,$3,$4,$5)",
        [
          randomUUID(),
          FIXTURES.organization,
          p.projectId,
          i === 104 ? "За пределами первой страницы" : "Плановая " + i,
          FIXTURES.alice,
        ],
      );
    await login(page, open.key);
    await page.getByRole("textbox", { name: "Поиск задач проекта" }).fill("За пределами");
    await expect(page.getByTestId("task-row")).toHaveCount(1);
    await expect(page.getByRole("region", { name: "Колонка Идеи", exact: true })).toContainText(
      "За пределами первой страницы",
    );
    await page.getByTestId("task-row").locator(".shell-task-open").click();
    const panel = page.getByTestId("task-card-panel");
    await panel.getByLabel("Найти подзадачу по названию или номеру").fill(open.key);
    const choices = panel.getByLabel("Существующая подзадача");
    await expect(choices.locator('option[value="' + open.id + '"]')).toHaveCount(1);
    await choices.selectOption(open.id);
    await expect(panel.getByRole("button", { name: "Привязать", exact: true })).toBeEnabled();
  } finally {
    await dropScratchProject(p.projectId, db);
  }
});

test("owner can find by key, isolate incomplete commitments, rank numeric impact and accept a milestone", async ({
  page,
}) => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    const field = await (
      await request(
        `/api/v1/projects/${p.projectId}/fields`,
        jwt,
        "POST",
        command({ name: "Влияние", type: "number", showOnCard: false }),
      )
    ).json();
    const milestone = await make(p.projectId, jwt, "Принять пробную выдачу", {
      milestone: true,
      dueDate: "2027-01-15",
      assigneeIds: [FIXTURES.alice],
    });
    const second = await make(p.projectId, jwt, "Согласовать следующий срез");
    expect(
      (
        await request(
          `/api/v1/tasks/${milestone.id}`,
          jwt,
          "PATCH",
          command({ fields: { [field.id]: 10 } }, milestone.version),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await request(
          `/api/v1/tasks/${second.id}`,
          jwt,
          "PATCH",
          command({ fields: { [field.id]: 2 } }, second.version),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await request(
          `/api/v1/tasks/${milestone.id}/estimate`,
          jwt,
          "PATCH",
          command({ estimateSeconds: 7200 }, 0),
        )
      ).status,
    ).toBe(200);
    await login(page, milestone.key);
    await page.getByRole("button", { name: "Список", exact: true }).click();
    const table = page.getByRole("region", { name: "Таблица задач" });
    const rows = table.locator("tbody tr[data-task-id]");
    await page.getByLabel("Поиск задач проекта").fill(milestone.key);
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("2ч 0м 0с");
    await page.getByLabel("Поиск задач проекта").fill("");
    await page.getByLabel("Фильтр по исполнителю").selectOption({ label: "Без исполнителя" });
    await page.getByRole("button", { name: "Срок", exact: true }).click();
    await page.getByRole("button", { name: "Без срока", exact: true }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(second.title);
    await page.getByRole("button", { name: "Сбросить фильтры", exact: true }).click();
    const sort = page.getByLabel("Сортировка задач");
    await sort.selectOption({ label: "Влияние · по возрастанию" });
    await expect(rows.first()).toHaveAttribute("data-task-id", second.id);
    await sort.selectOption({ label: "Влияние · по убыванию" });
    await expect(rows.first()).toHaveAttribute("data-task-id", milestone.id);
    await rows
      .first()
      .getByRole("button", { name: "Открыть задачу: " + milestone.title, exact: true })
      .click();
    const review = page.getByRole("region", { name: "Приёмка вехи" });
    await review.getByRole("button", { name: "Начать приёмку" }).click();
    await review.getByLabel("Критерий приёмки").fill("Все три заказа выданы в срок");
    await review.getByRole("button", { name: "Записать решение" }).click();
    await expect(review.getByText("Ожидает приёмки", { exact: true })).toBeVisible();
    await review.getByRole("button", { name: "Добавить решение" }).click();
    await expect(review.getByLabel("Критерий приёмки")).toHaveValue("Все три заказа выданы в срок");
    await review.getByRole("combobox", { name: "Решение", exact: true }).selectOption("accepted");
    await review.getByLabel("Фактический результат").fill("Три заказа выданы и сверены");
    await review.getByLabel("Ссылка на подтверждение (необязательно)").fill("https://example.test/receipt");
    await review.getByRole("button", { name: "Записать решение" }).click();
    await expect(review.getByText("Принято", { exact: true })).toBeVisible();
    await page.reload();
    await expect(review.getByText("Три заказа выданы и сверены", { exact: true })).toBeVisible();
    await expect(review.getByRole("link", { name: "Открыть подтверждение" })).toHaveAttribute(
      "href",
      "https://example.test/receipt",
    );
    await review.getByText("Предыдущие решения", { exact: true }).click();
    await expect(review.getByText("Ожидает приёмки", { exact: true })).toBeVisible();
  } finally {
    await dropScratchProject(p.projectId, db);
  }
});
