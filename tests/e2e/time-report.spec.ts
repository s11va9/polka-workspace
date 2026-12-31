import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema, EstimateSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("estimate draft survives CAS, exact DST project report and mobile layout", async ({ page }) => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: f.projectId, title: "Оценка интерфейса" }),
        )
      ).json(),
    );
    await request(
      `/api/v1/tasks/${task.id}/time/entries`,
      jwt,
      "POST",
      command({ startedAt: "2026-03-08T05:00:00Z", durationSeconds: 86400 }),
    );
    expect(
      (
        await request(
          `/api/v1/tasks/${task.id}/estimate`,
          jwt,
          "PATCH",
          command({ estimateSeconds: 3619 }, 0),
        )
      ).status,
    ).toBe(200);
    const other = await request(
      "/api/v1/tasks",
      jwt,
      "POST",
      command({ projectId: f.projectId, title: "Неоценённая задача" }),
    );
    expect(other.status).toBe(201);
    await page.goto("/?task=" + task.key);

    await signIn(page, "alice");
    const section = page.getByLabel("Оценка задачи");
    await page.getByText("План и время", { exact: true }).click();
    await section.getByRole("button", { name: "Изменить оценку" }).click();
    const dialog = page.getByRole("dialog", { name: "Оценка трудозатрат" });
    await expect(dialog.getByLabel("Секунды", { exact: true })).toHaveValue("19");
    await dialog.getByLabel("Часы", { exact: true }).fill("25");
    // A concurrent actor changes the independent estimate version after the draft opens.
    expect(
      (
        await request(
          `/api/v1/tasks/${task.id}/estimate`,
          jwt,
          "PATCH",
          command({ estimateSeconds: 3600 }, 1),
        )
      ).status,
    ).toBe(200);
    await dialog.getByRole("button", { name: "Сохранить оценку", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Использовать текущую версию" })).toBeVisible();
    await expect(dialog.getByLabel("Часы", { exact: true })).toHaveValue("25");
    await dialog.getByRole("button", { name: "Использовать текущую версию" }).click();
    await dialog.getByRole("button", { name: "Сохранить оценку", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(
      EstimateSchema.parse(await (await request(`/api/v1/tasks/${task.id}/estimate`, jwt)).json())
        .estimateSeconds,
    ).toBe(90019);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(section).toContainText("25ч 0м 19с");
    await section.scrollIntoViewIfNeeded();
    await expect(section).toBeInViewport();
    await page.screenshot({ path: ".local/evidence/F031-estimate.png", fullPage: true });
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: "Время", exact: true }).click();
    const report = page.getByLabel("Отчёт времени");
    await report.getByLabel("Начало периода").fill("08.03.2026");
    await report.getByLabel("Конец периода").fill("08.03.2026");
    await report.getByLabel("Часовой пояс отчёта").fill("America/New_York");
    await report.getByRole("button", { name: "Показать", exact: true }).click();
    await expect(report.getByTestId("period-actual")).toHaveText("23 ч");
    await expect(report).toContainText("Оценка всего проекта");
    await expect(report).toContainText("25 ч 19 с");
    await expect(report.getByTestId("period-actual")).toHaveAttribute("title", "23ч 0м 0с");
    await report.getByLabel("Начало периода").fill("09.03.2026");
    await report.getByRole("button", { name: "Показать", exact: true }).click();
    await expect(report.getByRole("alert")).toContainText("Проверьте даты");
    await expect(report.getByRole("status")).toContainText(
      "Показан предыдущий отчёт · 08.03.2026 — 08.03.2026",
    );
    await expect(report.getByTestId("period-actual")).toHaveText("23 ч");
    await report.getByLabel("Начало периода").fill("08.03.2026");
    await report.getByRole("button", { name: "Показать", exact: true }).click();
    await expect(report.getByRole("alert")).toHaveCount(0);
    await report.getByLabel("Автор отчёта").selectOption(FIXTURES.alice);
    await report.getByRole("button", { name: "Показать", exact: true }).click();
    await report.getByRole("button", { name: "Все оценки и факт", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("rows")).toBe("all");
    await page.reload();
    await expect(report.getByTestId("period-actual")).toHaveText("23 ч");
    await expect(report.getByLabel("Начало периода")).toHaveValue("08.03.2026");
    await expect(report.getByLabel("Часовой пояс отчёта")).toHaveValue("America/New_York");
    await expect(report.getByLabel("Автор отчёта")).toHaveValue(FIXTURES.alice);
    await expect(report.getByRole("button", { name: "Все оценки и факт", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: ".local/evidence/F031-report.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await page.screenshot({ path: ".local/evidence/F031-mobile.png", fullPage: true });
    const dates = report.getByRole("button", { name: "Период и автор" });
    await expect(dates).toHaveAttribute("aria-expanded", "false");
    await expect(report.getByLabel("Начало периода")).toBeHidden();
    await expect(report.getByRole("status")).toContainText("America/New_York");
    await dates.click();
    await expect(report.getByLabel("Начало периода")).toHaveValue("08.03.2026");
    await expect(report.getByLabel("Автор отчёта")).toHaveValue(FIXTURES.alice);
    await report.getByRole("button", { name: "Показать", exact: true }).click();
    await expect(dates).toHaveAttribute("aria-expanded", "false");
    await report.getByRole("button", { name: "Задачи без оценки" }).click();
    await expect(report.getByRole("table")).toContainText("Неоценённая задача");
    await expect(report.getByRole("table")).not.toContainText(task.title);
    await expect(report.getByTestId("period-actual")).toHaveText("23 ч");
    await page.reload();
    await expect(report.getByRole("button", { name: "Без оценки", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await report.getByRole("button", { name: "Моё время" }).click();
    await expect(report.getByLabel("Автор отчёта")).toHaveValue("");
    await report.getByRole("button", { name: "Сегодня", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("from")).not.toBe("2026-03-08");
    const current = new URL(page.url()).searchParams;
    expect(current.get("from")).toEqual(current.get("to"));
  } finally {
    await dropScratchProject(f.projectId, db);
  }
});
