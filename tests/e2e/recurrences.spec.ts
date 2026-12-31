import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema, WorkTemplateCardSchema, RecurrenceSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
test.use({ locale: "ru-RU" });
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("recurrence preview, retained CAS draft, pause/edit/resume/history/archive and mobile", async ({
  page,
}) => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    await request(
      `/api/v1/projects/${f.projectId}`,
      jwt,
      "PATCH",
      command({ name: "Продукт · регулярная работа" }, 1),
    );
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: f.projectId, title: "Еженедельный обзор" }),
        )
      ).json(),
    );
    const t = WorkTemplateCardSchema.parse(
      await (
        await request(`/api/v1/projects/${f.projectId}/work-templates`, jwt, "POST", {
          commandId: crypto.randomUUID(),
          expectedSourceVersion: task.version,
          payload: { sourceTaskId: task.id, name: "Обзор недели" },
        })
      ).json(),
    );
    await page.goto("/?task=" + task.key);

    await signIn(page, "alice");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: "Шаблоны", exact: true }).click();
    await page.getByRole("button", { name: "Повторения", exact: true }).click();
    await page.getByRole("button", { name: "Создать повторение", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Новое повторение" });
    await dialog.getByLabel("Название повторения", { exact: true }).fill("Обзор по пятницам");
    await dialog.getByLabel("Шаблон", { exact: true }).selectOption(t.id);
    await dialog.getByLabel("Целевая доска", { exact: true }).selectOption(task.boardId!);
    await dialog.getByLabel("Начало", { exact: true }).fill("2027-01-01");
    await dialog.getByLabel("Последний день", { exact: true }).fill("2027-02-01");
    await dialog.getByLabel("Часовой пояс", { exact: true }).fill("Europe/Moscow");
    await dialog.getByLabel("Частота", { exact: true }).selectOption("WEEKLY");
    await dialog.getByLabel("Пт", { exact: true }).check();
    await dialog.getByLabel("Пропустить даты", { exact: true }).fill("2027-01-01");
    await expect(dialog.getByLabel("Ближайшие запуски")).toContainText("2027-01-08");
    await expect(dialog.getByLabel("Ближайшие запуски")).not.toContainText("2027-01-01");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: ".local/evidence/F032-recurrence-preview.png", animations: "disabled" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await expect.poll(() => dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: ".local/evidence/F032-recurrence-mobile.png", animations: "disabled" });
    await dialog.getByRole("button", { name: "Сохранить расписание", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const row = page
      .getByLabel("Повторяющаяся работа")
      .locator("article")
      .filter({ hasText: "Обзор по пятницам" });
    await expect(row).toContainText("Работает");
    await row.getByRole("button", { name: "Пауза", exact: true }).click();
    await expect(row).toContainText("На паузе");
    await row.getByRole("button", { name: "Настроить", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Настроить повторение" });
    await edit.getByLabel("Название повторения", { exact: true }).fill("Мой сохранённый черновик");
    const saved = (
      await db.query("SELECT id,version FROM recurrence_schedules WHERE project_id=$1", [f.projectId])
    ).rows[0];
    await request(
      `/api/v1/recurrences/${saved.id}`,
      jwt,
      "PATCH",
      command({ action: "pause" }, saved.version),
    );
    await edit.getByRole("button", { name: "Сохранить расписание", exact: true }).click();
    await expect(edit.getByRole("alert")).toBeVisible();
    await expect(edit.getByLabel("Название повторения", { exact: true })).toHaveValue(
      "Мой сохранённый черновик",
    );
    await edit.getByRole("button", { name: "Обновить версию, сохранив черновик" }).click();
    await expect(edit).toContainText("Актуальная версия загружена");
    await edit.getByRole("button", { name: "Сохранить расписание", exact: true }).click();
    await expect(edit).toHaveCount(0);
    const next = page
      .getByLabel("Повторяющаяся работа")
      .locator("article")
      .filter({ hasText: "Мой сохранённый черновик" });
    await expect(next).toContainText("На паузе");
    await next.getByRole("button", { name: "Возобновить", exact: true }).click();
    await expect(next).toContainText("Работает");
    await next.getByRole("button", { name: "История", exact: true }).click();
    const history = page.getByRole("dialog", { name: "История повторения" });
    await expect(history).toContainText("Запусков ещё не было");
    await page.keyboard.press("Escape");
    await next.getByRole("button", { name: "Настроить", exact: true }).click();
    await page.getByRole("button", { name: "Архивировать расписание", exact: true }).click();
    await page.getByRole("button", { name: "Подтвердить архивирование", exact: true }).click();
    await expect(next).toContainText("Архив");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: ".local/evidence/F032-recurrence-list.png", animations: "disabled" });
    const final = RecurrenceSchema.parse(
      await (await request(`/api/v1/recurrences/${saved.id}`, jwt)).json(),
    );
    expect(final.state).toBe("archived");
    expect(final.pattern.excludeDates).toEqual(["2027-01-01"]);
  } finally {
    await dropScratchProject(f.projectId, db);
  }
});
