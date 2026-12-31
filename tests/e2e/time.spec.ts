import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema, TimeEntriesSchema, ActiveTimerSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("server timer survives reload, stop once, manual seconds and audited correction retain exact sum", async ({
  page,
}) => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: f.projectId, title: "Работа над интерфейсом" }),
        )
      ).json(),
    );
    await page.goto("/?task=" + task.key);

    await signIn(page, "alice");
    await expect(page.getByTestId("task-card-panel")).toBeVisible();
    const timer = page.getByRole("region", { name: "Таймер учёта рабочего времени" });
    await expect(timer.getByRole("button", { name: "Начать учёт" })).toBeInViewport();
    await timer.getByRole("button", { name: "Начать учёт", exact: true }).click();
    await expect(timer.getByRole("button", { name: "Остановить и записать", exact: true })).toBeVisible();
    const active = ActiveTimerSchema.parse(await (await request("/api/v1/time/active", jwt)).json());
    expect(active.timer?.task?.id).toBe(task.id);
    await page.reload();
    await expect(page.getByTestId("task-card-panel")).toBeVisible();
    await expect(timer.getByRole("button", { name: "Остановить и записать" })).toBeInViewport();
    await timer.getByRole("button", { name: "Остановить и записать", exact: true }).click();
    await expect(timer.getByRole("button", { name: "Начать учёт", exact: true })).toBeVisible();
    const before = TimeEntriesSchema.parse(
      await (await request(`/api/v1/tasks/${task.id}/time`, jwt)).json(),
    );
    expect(before.entries).toHaveLength(1);
    await page.getByText("План и время", { exact: true }).click();
    const panel = page.getByLabel("Учёт времени задачи");
    await panel.getByRole("button", { name: "Добавить время вручную", exact: true }).click();
    let dialog = page.getByRole("dialog", { name: "Добавить трудозатраты" });
    await expect(dialog.getByLabel("Дата начала", { exact: true })).toHaveValue(/^\d{2}\.\d{2}\.\d{4}$/);
    await expect(dialog.getByLabel("Время начала", { exact: true })).toHaveValue(/^\d{2}:\d{2}:\d{2}$/);
    await dialog.getByLabel("Часы", { exact: true }).fill("0");
    await dialog.getByLabel("Минуты", { exact: true }).fill("1");
    await dialog.getByRole("button", { name: "Указать секунды" }).click();
    await dialog.getByLabel("Секунды", { exact: true }).fill("13");
    await dialog.getByLabel("Комментарий трудозатрат").fill("Разбор макета");
    await dialog.getByRole("button", { name: "Сохранить время", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panel).toContainText("Разбор макета");
    let after = TimeEntriesSchema.parse(await (await request(`/api/v1/tasks/${task.id}/time`, jwt)).json());
    expect(after.totalSeconds).toBe(String(BigInt(before.totalSeconds) + 73n));
    await panel
      .locator("article")
      .filter({ hasText: "Разбор макета" })
      .getByRole("button", { name: "Исправить", exact: true })
      .click();
    dialog = page.getByRole("dialog", { name: "Исправить трудозатраты" });
    await expect(dialog.getByLabel("Секунды", { exact: true })).toHaveValue("13");
    await dialog.getByLabel("Минуты", { exact: true }).fill("0");
    await dialog.getByLabel("Причина исправления").fill("Уточнили длительность");
    await dialog.getByRole("button", { name: "Сохранить время", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    after = TimeEntriesSchema.parse(await (await request(`/api/v1/tasks/${task.id}/time`, jwt)).json());
    expect(after.totalSeconds).toBe(String(BigInt(before.totalSeconds) + 13n));
    expect(after.totalEntries).toBe(2);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({ path: ".local/evidence/F030-time.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({ path: ".local/evidence/F030-mobile.png", fullPage: true });
  } finally {
    await dropScratchProject(f.projectId, db);
  }
});
