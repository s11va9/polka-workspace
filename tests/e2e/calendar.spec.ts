import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("calendar day/week/month, date range invariant, canonical card, zone labels, drag preview and mobile", async ({
  page,
}) => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    await db.query("UPDATE projects SET name=$2 WHERE id=$1", [f.projectId, "Календарь продукта"]);
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({
            projectId: f.projectId,
            title: "Подготовка запуска",
            startDate: "2026-10-10",
            dueDate: "2026-10-12",
          }),
        )
      ).json(),
    );
    await request(
      "/api/v1/tasks",
      jwt,
      "POST",
      command({ projectId: f.projectId, title: "Контрольная дата", dueDate: "2026-10-15" }),
    );
    await page.goto("/?task=" + task.key);

    await signIn(page, "alice");
    await expect(page.getByTestId("task-card-panel")).toBeVisible();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: "Календарь", exact: true }).click();
    const calendar = page.getByLabel("Календарь задач");
    const controls = calendar.getByRole("group", { name: "Фильтры и поиск задач" });
    await expect(controls.getByLabel("Часовой пояс календаря")).toBeVisible();
    await expect(controls.getByRole("button", { name: "Месяц", exact: true })).toBeVisible();
    await controls.getByLabel("Дата календаря").fill("10.10.2026");
    const display = controls.getByLabel("Отображение задач в календаре");
    await expect(display).toHaveValue("deadlines");
    await expect(calendar.getByRole("button", { name: task.title, exact: true })).toHaveCount(1);
    await expect(calendar.locator('[data-date="2026-10-12"] .calendar-title')).toHaveText(task.title);
    await display.selectOption("bounds");
    await expect(calendar.locator(".calendar-title").filter({ hasText: task.title })).toHaveCount(2);
    await expect(calendar.locator('[data-date="2026-10-10"] .calendar-title')).toHaveText(task.title);
    await expect(calendar.locator('[data-date="2026-10-11"] .calendar-title')).toHaveCount(0);
    await display.selectOption("span");
    await expect(calendar.getByRole("button", { name: task.title, exact: true })).toHaveCount(3);
    await calendar.getByRole("button", { name: "День", exact: true }).click();
    await expect(calendar.getByRole("button", { name: task.title, exact: true })).toHaveCount(1);
    await calendar.getByRole("button", { name: "Изменить даты: " + task.title, exact: true }).click();
    let dialog = page.getByRole("dialog", { name: "Даты задачи", exact: true });
    const saveDates = dialog.getByRole("button", { name: "Сохранить даты", exact: true });
    for (const [label, original] of [
      ["Начало периода", "10.10.2026"],
      ["Окончание периода", "12.10.2026"],
    ] as const) {
      const field = dialog.getByLabel(label);
      await field.fill("31.02.2026");
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(dialog.getByRole("alert")).toContainText("существующую дату");
      await expect(saveDates).toBeDisabled();
      await field.press("Enter");
      await expect(dialog).toBeVisible();
      await field.fill(original);
      await expect(saveDates).toBeEnabled();
    }
    await dialog.getByLabel("Окончание периода").fill("01.10.2026");
    await dialog.getByRole("button", { name: "Сохранить даты", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("Начало должно");
    await dialog.getByLabel("Начало периода").fill("11.10.2026");
    await dialog.getByLabel("Окончание периода").fill("13.10.2026");
    await dialog.getByRole("button", { name: "Сохранить даты", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(calendar.getByRole("button", { name: task.title, exact: true })).toHaveCount(0);
    await calendar.getByLabel("Дата календаря").fill("11.10.2026");
    await expect(calendar.getByRole("button", { name: task.title, exact: true })).toHaveCount(1);
    await calendar.getByRole("button", { name: "Неделя", exact: true }).click();
    await expect(calendar.getByRole("button", { name: task.title, exact: true })).toHaveCount(1);
    await calendar.getByRole("button", { name: "Месяц", exact: true }).click();
    await expect(calendar.getByRole("button", { name: task.title, exact: true })).toHaveCount(3);
    await calendar.getByRole("button", { name: task.title, exact: true }).first().click();
    const card = page.getByTestId("task-card-panel");
    await expect(card.getByLabel("Начало задачи")).toHaveValue("11.10.2026");
    await expect(card.getByLabel("Срок задачи")).toHaveValue("13.10.2026");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    for (const zone of ["Pacific/Kiritimati", "Pacific/Honolulu"]) {
      await calendar.getByLabel("Часовой пояс календаря").selectOption(zone);
      await expect(calendar.getByLabel("Дата календаря")).toHaveValue("11.10.2026");
      await expect(calendar.getByRole("button", { name: task.title, exact: true })).toHaveCount(3);
    }
    await controls.getByRole("button", { name: "Неделя", exact: true }).click();
    await page.getByRole("button", { name: "Гантт", exact: true }).click();
    await page.getByRole("button", { name: "Календарь", exact: true }).click();
    await page.reload();
    await expect(controls.getByLabel("Дата календаря")).toHaveValue("11.10.2026");
    await expect(controls.getByLabel("Часовой пояс календаря")).toHaveValue("Pacific/Honolulu");
    await expect(controls.getByRole("button", { name: "Неделя" })).toHaveAttribute("aria-pressed", "true");
    await controls.getByRole("button", { name: "Месяц", exact: true }).click();
    const lastDay = calendar.getByRole("region", { name: "2026-10-13", exact: true });
    const handle = lastDay.getByRole("button", { name: "Изменить даты: " + task.title, exact: true });
    await handle.dragTo(lastDay, { targetPosition: { x: 8, y: 8 } });
    await expect(page.getByRole("dialog", { name: "Даты задачи" })).toHaveCount(0);
    await handle.dragTo(calendar.getByRole("region", { name: "2026-10-16", exact: true }));
    dialog = page.getByRole("dialog", { name: "Даты задачи", exact: true });
    await expect(dialog.getByLabel("Начало периода")).toHaveValue("14.10.2026");
    await expect(dialog.getByLabel("Окончание периода")).toHaveValue("16.10.2026");
    await dialog.getByRole("button", { name: "Сохранить даты", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const after = TaskCardSchema.parse(await (await request("/api/v1/tasks/" + task.id, jwt)).json());
    expect(after.startDate).toBe("2026-10-14");
    expect(after.dueDate).toBe("2026-10-16");
    expect(after.version).toBe(task.version + 2);
    let boundary = page.waitForResponse(
      (r) => r.url().endsWith("/calendar") && r.request().postDataJSON()?.from === "2000-01-01",
    );
    await calendar.getByLabel("Дата календаря").fill("01.01.2000");
    expect((await boundary).status()).toBe(200);
    await expect(calendar.getByRole("alert")).toHaveCount(0);
    boundary = page.waitForResponse(
      (r) => r.url().endsWith("/calendar") && r.request().postDataJSON()?.to === "2199-12-31",
    );
    await calendar.getByLabel("Дата календаря").fill("31.12.2199");
    expect((await boundary).status()).toBe(200);
    await expect(calendar.getByRole("alert")).toHaveCount(0);
    await calendar.getByLabel("Дата календаря").fill("14.10.2026");
    await expect(calendar.getByRole("button", { name: task.title, exact: true })).toHaveCount(3);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: ".local/evidence/F028-month.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    const selectedDay = calendar.locator('.calendar-day[tabindex="0"]');
    await expect(selectedDay).toHaveCount(1);
    await selectedDay.press("ArrowRight");
    await expect(selectedDay).toHaveAttribute("data-date", "2026-10-15");
    await expect(selectedDay).toBeFocused();
    await page.screenshot({ path: ".local/evidence/F028-mobile.png", fullPage: true });
    await expect(controls.getByRole("textbox", { name: "Поиск задач проекта" })).toBeVisible();
    await controls.getByRole("button", { name: "Сегодня", exact: true }).click();
    await expect(selectedDay).toHaveAttribute("data-today", "true");
    await expect(selectedDay).toBeFocused();
    const longTask = await request(
      "/api/v1/tasks",
      jwt,
      "POST",
      command({
        projectId: f.projectId,
        title: "Приёмка в августе",
        startDate: "2027-08-01",
        dueDate: "2027-08-31",
      }),
    );
    expect(longTask.status).toBe(201);
    const adjacent = await request(
      "/api/v1/tasks",
      jwt,
      "POST",
      command({
        projectId: f.projectId,
        title: "Следующий месяц",
        dueDate: "2027-09-01",
      }),
    );
    expect(adjacent.status).toBe(201);
    const anchor = calendar.getByLabel("Дата календаря", { exact: true });
    await anchor.fill("31.08.2027");
    await anchor.press("Enter");
    const lastDayOfAugust = calendar.locator('.calendar-day[data-date="2027-08-31"]');
    await expect(lastDayOfAugust.locator("header")).toBeInViewport();
    await expect(
      lastDayOfAugust.getByRole("button", { name: "Приёмка в августе", exact: true }),
    ).toBeInViewport();
    await expect(calendar.locator(".calendar-range-summary")).toContainText("1 задача");
    await expect(calendar.locator('.calendar-day[data-date="2027-09-01"]')).toHaveCount(0);
    await display.selectOption("deadlines");
    await expect(calendar.locator(".calendar-task")).toHaveCount(1);
    await page.setViewportSize({ width: 1440, height: 960 });
    await expect(calendar.locator(".calendar-range-summary")).toContainText("2 задачи");
    await expect(calendar.locator('.calendar-day[data-date="2027-09-01"] .calendar-title')).toHaveText(
      "Следующий месяц",
    );
  } finally {
    await dropScratchProject(f.projectId, db);
  }
});
