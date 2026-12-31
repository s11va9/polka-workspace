import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test.use({ locale: "ru-RU" });
test("branded entry, link editor, dense calendar and sticky Gantt remain usable at desktop/mobile", async ({
  page,
}) => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    const tasks = [];
    for (let i = 0; i < 18; i++) {
      tasks.push(
        TaskCardSchema.parse(
          await (
            await request(
              "/api/v1/tasks",
              jwt,
              "POST",
              command({
                projectId: f.projectId,
                title: `Проверка интерфейса ${i + 1} — длинное название задачи`,
                startDate: "2026-10-11",
                dueDate: "2026-10-12",
                priority: i === 0 ? "high" : "medium",
              }),
            )
          ).json(),
        ),
      );
    }
    await page.goto("/?task=" + tasks[0]!.key);
    await expect(page.getByRole("heading", { name: "Всё на своих местах." })).toBeVisible();
    await expect(page.locator("#username")).toBeVisible();
    await expect(page.locator("#password")).toHaveAttribute("autocomplete", "current-password");
    await expect(page.getByRole("button", { name: "Войти в ПОЛКУ", exact: true })).toHaveCount(1);
    await page.getByRole("button", { name: "Показать пароль" }).click();
    await expect(page.locator("#password")).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Скрыть пароль" }).click();
    await expect(page.locator("#password")).toHaveAttribute("type", "password");
    await expect(page.getByRole("link", { name: /макет/ })).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 960 });

    await signIn(page, "alice");
    const panel = page.getByTestId("task-card-panel"),
      editor = panel.getByRole("textbox", { name: "Описание задачи" });
    await editor.fill("Сверить готовый интерфейс");
    await editor.press("ControlOrMeta+a");
    await panel.getByRole("button", { name: "Жирный", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Жирный", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await panel.getByRole("button", { name: "Ссылка", exact: true }).click();
    const link = page.getByRole("dialog", { name: "Ссылка в описании" });
    await link.getByLabel("Адрес ссылки").fill("javascript:alert(1)");
    await link.getByRole("button", { name: "Применить ссылку" }).click();
    await expect(link.getByRole("alert")).toBeVisible();
    await link.getByLabel("Адрес ссылки").fill("https://example.com/design");
    await link.getByRole("button", { name: "Применить ссылку" }).click();
    await expect(link).toHaveCount(0);
    await expect(panel.getByText("Изменения сохранены", { exact: true })).toBeVisible();
    const saved = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${tasks[0]!.id}`, jwt)).json());
    expect(JSON.stringify(saved.description)).toContain("https://example.com/design");
    expect(JSON.stringify(saved.description)).not.toContain("javascript:");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: "Календарь", exact: true }).click();
    const calendar = page.getByLabel("Календарь задач");
    await calendar.getByLabel("Дата календаря").fill("2026-10-11");
    await expect(calendar.getByLabel("Отображение задач в календаре")).toHaveValue("deadlines");
    await expect(calendar.locator('.calendar-day[data-date="2026-10-11"] .calendar-task')).toHaveCount(0);
    const dense = calendar.locator('.calendar-day[data-date="2026-10-12"]');
    await expect(dense.locator(".calendar-task")).toHaveCount(18);
    expect((await dense.boundingBox())!.height).toBeLessThan(180);
    await expect(dense.locator(".calendar-task:visible")).toHaveCount(2);
    const more = dense.getByRole("button", { name: /^Ещё 16 · открыть/ });
    await expect(more).toBeInViewport();
    await more.click();
    await expect(dense.locator(".calendar-task:visible")).toHaveCount(18);
    await dense.locator(".calendar-task").last().scrollIntoViewIfNeeded();
    await expect(dense.locator(".calendar-task").last()).toBeInViewport();
    await page.getByRole("button", { name: "Гантт", exact: true }).click();
    const gantt = page.getByLabel("Гантт задач");
    await gantt.getByLabel("Начало шкалы Гантта").fill("2026-10-11");
    await expect(gantt.locator(".gantt-row")).toHaveCount(18);
    const scroll = gantt.locator(".gantt-scroll");
    await scroll.evaluate((el) => {
      el.scrollTop = 250;
      el.scrollLeft = 200;
    });
    const bounds = (await scroll.boundingBox())!,
      scale = (await gantt.locator(".gantt-scale").boundingBox())!;
    expect(Math.abs(scale.y - bounds.y)).toBeLessThan(3);
    const label = (await gantt.locator(".gantt-label").nth(6).boundingBox())!;
    expect(Math.abs(label.x - bounds.x)).toBeLessThan(3);
    expect(label.width).toBe(270);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(gantt.locator(".gantt-scroll")).toBeVisible();
    await gantt.getByRole("button", { name: "Список задач", exact: true }).click();
    await expect(gantt.locator(".gantt-mobile-list")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByRole("button", { name: "Гантт · Ещё представления", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Календарь", exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByRole("button", { name: "Сменить тему", exact: true }).click();
    await expect(page.getByTestId("working-shell")).toHaveAttribute("data-theme", "dark");
  } finally {
    await page.close();
    await dropScratchProject(f.projectId, db);
  }
});
