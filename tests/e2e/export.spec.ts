import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { scratchProject, dropScratchProject, token, request, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => pool.end());
for (const mobile of [false, true])
  test(`export stays compact and downloadable (${mobile ? "mobile dark" : "desktop keyboard"})`, async ({
    page,
  }) => {
    const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool),
      jwt = await token();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      expect(
        (
          await request(
            "/api/v1/tasks",
            jwt,
            "POST",
            command({ projectId: f.projectId, title: "Задача выгрузки" }),
          )
        ).status,
      ).toBe(201);
      if (mobile) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.addInitScript(() => localStorage.setItem("polka.theme", "dark"));
      }
      await page.addInitScript(({ id, me }) => localStorage.setItem("polka.project." + me, id), {
        id: f.projectId,
        me: FIXTURES.alice,
      });
      await page.goto("/");

      await signIn(page, "alice");
      await expect(page.getByTestId("working-shell")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Тест " + f.projectId, exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Настройки проекта и задачи" }).click();
      await page.getByRole("menuitem", { name: "Экспорт задач…" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: "Экспорт задач", exact: true })).toBeVisible();
      const language = dialog.getByLabel("Язык файла", { exact: true });
      await expect(language).toHaveValue("ru");
      await language.selectOption(mobile ? "zh-CN" : "en");
      await dialog.getByRole("button", { name: "Подготовить файл" }).click();
      await expect(dialog.getByText("Готово", { exact: true })).toBeVisible({ timeout: 30000 });
      await page.screenshot({
        path: `.local/evidence/F035-${mobile ? "mobile-dark" : "desktop"}.png`,
        fullPage: true,
      });
      expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      const download = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Скачать", exact: true }).click();
      const file = await download;
      expect(file.suggestedFilename()).toMatch(mobile ? /^波尔卡-任务-.*\.csv$/ : /^Polka-tasks-.*\.csv$/);
      const content = await readFile(await file.path(), "utf8");
      expect(content).toContain(mobile ? '"编号","任务","状态"' : '"Key","Task","Status"');
      expect(content).toContain("Задача выгрузки");
      await dialog.locator(".export-details summary").first().click();
      await expect(dialog.locator(".export-details").first()).toContainText("Выгружены задачи");
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await page.getByRole("button", { name: "Настройки проекта и задачи" }).click();
      await page.getByRole("menuitem", { name: "Экспорт задач…" }).click();
      await expect(page.getByRole("dialog").getByText("Готово", { exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await page.close();
      await pool.query("DELETE FROM export_runs WHERE scope_project_id=$1", [f.projectId]);
      await dropScratchProject(f.projectId, pool);
    }
  });
