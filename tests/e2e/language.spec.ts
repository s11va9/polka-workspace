import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { ProjectSchema } from "@polka/contracts";
import { command, dropScratchProject, profile, request, token } from "../helpers.js";
import { signIn } from "../sign-in.js";

const pageLanguage = (page: Page, language: string) =>
  expect(page.locator("html")).toHaveAttribute("lang", language, { timeout: 15000 });
const choices = (page: Page) => page.locator(".profile-language-options");
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
test.afterAll(() => db.end());
const option = (page: Page, value: string) => choices(page).locator('input[value="' + value + '"]');
async function choose(page: Page, value: string, resolved: string) {
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/api/v1/me") && r.request().method() === "PATCH",
  );
  await option(page, value).locator("..").click();
  expect((await saved).ok()).toBe(true);
  await pageLanguage(page, resolved);
  await expect(option(page, value)).toBeChecked();
  await expect(choices(page)).toHaveAttribute("aria-busy", "false");
}

for (const [locale, language, brand, show] of [
  ["en-GB", "en", "Polka", "Show password"],
  ["ru-RU", "ru", "Полка", "Показать пароль"],
  ["zh-CN", "zh-CN", "波尔卡", "显示密码"],
  ["fr-FR", "en", "Polka", "Show password"],
] as const) {
  test.describe("sign-in with " + locale, () => {
    test.use({ locale });
    test("matches the browser language before the account is known", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator("#username")).toBeVisible();
      await pageLanguage(page, language);
      await expect(page.locator(".login-brand")).toHaveText(brand);
      await expect(page.locator("#login-password-toggle")).toHaveAttribute("aria-label", show);
      await expect(page.locator("body")).not.toContainText("undefined");
    });
  });
}

for (const [locale, projectLabel, startTask, placeholder, date, invalid, dueLabel] of [
  ["en-US", "Project name", "Add task to “Ideas”", "MM/DD/YYYY", "02/29/2028", "02/30/2028", "Task due date"],
  ["zh-CN", "项目名称", "在“想法”列添加任务", "YYYY-MM-DD", "2028-02-29", "2028-02-30", "任务截止日期"],
] as const) {
  test.describe("New project in " + locale, () => {
    test.use({ locale, viewport: { width: 1360, height: 900 } });
    test("localizes starter columns and date input while preserving task content", async ({ page }) => {
      await page.goto("/");
      await signIn(page, "alice");
      await page.locator(".project-add").first().click();
      const dialog = page.locator(".project-create-dialog");
      const projectName = "Проект · " + randomUUID();
      await dialog.getByLabel(projectLabel, { exact: true }).fill(projectName);
      const result = page.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().endsWith("/api/v1/projects"),
      );
      await dialog.locator('button[type="submit"]').click();
      const project = ProjectSchema.parse(await (await result).json());
      try {
        expect(project.name).toBe(projectName);
        await page.getByTitle(startTask, { exact: true }).first().click();
        const title = "Статус {0} · " + randomUUID().slice(0, 8);
        await page.locator("[data-task-create-input]").fill(title);
        const create = page.locator("form:has([data-task-create-input])");
        const field = create.getByPlaceholder(placeholder, { exact: true });
        await field.fill(invalid);
        const submit = create.locator('button[type="submit"]');
        await expect(submit).toBeDisabled();
        await field.fill(date);
        await field.blur();
        await expect(submit).toBeEnabled();
        const saved = page.waitForResponse(
          (r) => r.request().method() === "POST" && r.url().endsWith("/api/v1/tasks"),
        );
        await submit.click();
        expect(await (await saved).json()).toMatchObject({ title, dueDate: "2028-02-29" });
        await page.reload();
        await page.locator(".shell-task-open").filter({ hasText: title }).first().click();
        await expect(page.getByTestId("task-card-panel").getByLabel(dueLabel, { exact: true })).toHaveValue(
          date,
        );
        await page
          .getByText(locale === "en-US" ? "Settings and history" : "设置与历史记录", { exact: true })
          .click();
        const history = page.locator(".task-history");
        const language = locale === "en-US" ? "en" : "zh-CN";
        const activity = page.waitForResponse((r) => r.url().includes("/history?language=" + language));
        await history.locator("summary").click();
        expect((await activity).ok()).toBe(true);
        await expect(history).toContainText(title);
        await expect(history).toContainText(locale === "en-US" ? "Title" : "标题");
        await expect(history).toContainText(date);
      } finally {
        await page.close();
        await dropScratchProject(project.id, db);
      }
    });
  });
}

test.describe("account language", () => {
  test.use({ locale: "en-US" });
  test("switches immediately, follows the account to a phone, then returns to automatic detection", async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(110000);
    const original = await profile(await token("bob"));
    expect(original.language).toBe("auto");
    try {
      await page.goto("/?section=profile");
      await signIn(page, "bob");
      await expect(choices(page)).toBeVisible({ timeout: 20000 });
      await expect(option(page, "auto")).toBeChecked();
      await pageLanguage(page, "en");
      await choose(page, "ru", "ru");
      await expect(page.locator("#profile-language-title")).toHaveText("Язык интерфейса");
      await choose(page, "zh-CN", "zh-CN");
      await expect(page.locator("#profile-language-title")).toHaveText("界面语言");
      await page.reload();
      await expect(option(page, "zh-CN")).toBeChecked({ timeout: 15000 });
      await pageLanguage(page, "zh-CN");
      const phone = await browser.newContext({
        locale: "ru-RU",
        viewport: { width: 375, height: 812 },
        hasTouch: true,
      });
      try {
        const mobile = await phone.newPage();
        await mobile.goto(new URL("/?section=profile", baseURL).href);
        await expect(mobile.locator("#username")).toBeVisible();
        await pageLanguage(mobile, "ru");
        await signIn(mobile, "bob");
        await expect(option(mobile, "zh-CN")).toBeChecked({ timeout: 20000 });
        await pageLanguage(mobile, "zh-CN");
        expect(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
          true,
        );
        await choose(mobile, "en", "en");
        await choose(mobile, "auto", "ru");
        await expect(mobile.locator("#profile-language-title")).toHaveText("Язык интерфейса");
        await expect(mobile.locator(".profile-language [role=status]")).toContainText("Русский");
      } finally {
        await phone.close();
      }
      await page.reload();
      await expect(option(page, "auto")).toBeChecked({ timeout: 15000 });
      await pageLanguage(page, "en");
    } finally {
      // Only the disposable realm's own test account is modified. Restore on failure too.
      const jwt = await token("bob");
      const now = await profile(jwt);
      if (now.language !== original.language) {
        expect(
          (await request("/api/v1/me", jwt, "PATCH", command({ language: original.language }, now.version)))
            .status,
        ).toBe(200);
      }
    }
  });
});
