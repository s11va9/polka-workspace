// Live UI check: task/content edits are cancelled; login and read markers use normal app behavior.
import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { qaOrigin } from "./origin.mjs";
const origin = qaOrigin();
const projectId = process.env.POLKA_QA_PROJECT_ID;
const taskRef = process.env.POLKA_QA_TASK_REF;
const output = process.env.POLKA_QA_OUTPUT ?? "/workspace/.local/ui-mvp-focus";
if (!projectId || !taskRef || !process.env.POLKA_DEMO_PASSWORD)
  throw new Error("Provide QA project/task reference and local demo credentials");
await mkdir(output, { recursive: true });
for (const mobile of [false, true]) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    locale: "ru-RU",
    hasTouch: mobile,
    isMobile: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  const mode = mobile ? "mobile" : "desktop";
  async function width() {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  async function footerVisible() {
    const footer = page.locator(".task-card-footer"),
      box = await footer.boundingBox();
    await expect(footer.getByRole("button", { name: "Сохранить", exact: true })).toBeEnabled();
    expect(box).not.toBeNull();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(mobile ? 844 : 960);
  }
  try {
    await page.goto(origin + "/?task=" + encodeURIComponent(taskRef));
    await page.getByRole("button", { name: "Войти в ПОЛКУ" }).click();
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill(process.env.POLKA_DEMO_PASSWORD);
    await page.locator("#kc-login").click();
    await page.getByTestId("working-shell").waitFor();
    const panel = page.getByTestId("task-card-panel"),
      title = panel.getByRole("textbox", { name: "Название задачи" });
    await title.waitFor();
    await expect(
      page.locator(".shell-view-tabs").getByRole("button", { name: "Шаблоны", exact: true }),
    ).toHaveCount(0);
    await expect(panel.getByRole("button", { name: /Сохранить.*шаблон/ })).toHaveCount(0);
    // Check real controller registration with the normal user's active OIDC session, no DB bypass.
    expect(
      await page.evaluate(async (projectId) => {
        const key = Object.keys(sessionStorage).find((k) => k.startsWith("oidc.user:"));
        const user = JSON.parse(sessionStorage.getItem(key));
        const headers = { Authorization: "Bearer " + user.access_token };
        const statuses = [];
        for (const suffix of ["work-templates", "recurrences"])
          statuses.push((await fetch(`/api/v1/projects/${projectId}/${suffix}`, { headers })).status);
        return statuses;
      }, projectId),
    ).toEqual([404, 404]);
    const original = await title.inputValue();
    await title.fill(original + " · проверка интерфейса");
    await footerVisible();
    await panel.getByRole("button", { name: "Обсуждение", exact: true }).click();
    await footerVisible();
    await panel.getByRole("button", { name: "Контекст", exact: true }).click();
    await page.screenshot({ path: `${output}/${mode}-task-save.png`, animations: "disabled" });
    await panel.locator(".task-card-scroll").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await footerVisible();
    await panel.getByRole("button", { name: "Отменить изменения", exact: true }).click();
    await expect(title).toHaveValue(original);
    await expect(panel.locator(".task-card-footer")).toHaveCount(0);
    const checklist = panel.getByRole("region", { name: "Чек-лист задачи", exact: true });
    await checklist.scrollIntoViewIfNeeded();
    const first = checklist.locator("li").first(),
      menu = first.getByRole("button", { name: /^Действия пункта/ });
    const compact = await first.boundingBox();
    expect(compact.height).toBeLessThan(mobile ? 90 : 75);
    if (mobile) {
      await expect(menu).toHaveCSS("opacity", "1");
      await menu.tap();
    } else {
      await menu.focus();
      await expect(menu).toHaveCSS("opacity", "1");
      await menu.press("Enter");
    }
    const edit = page.getByRole("menuitem", { name: /^Редактировать пункт/ });
    await expect(edit).toBeVisible();
    await page.screenshot({ path: `${output}/${mode}-checklist-menu.png`, animations: "disabled" });
    await edit.click();
    await expect(first.getByRole("textbox", { name: "Текст пункта" })).toBeVisible();
    await first.getByRole("button", { name: "Отмена", exact: true }).click();
    await width();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await expect(page.locator(".shell-board [data-testid=task-row]").first()).toBeVisible();
    await width();
    await page.screenshot({ path: `${output}/${mode}-board.png`, animations: "disabled" });
    for (const view of ["Календарь", "Гантт"]) {
      await page.getByRole("button", { name: view, exact: true }).click();
      await page
        .locator(
          view === "Календарь" ? ".calendar-task" : mobile ? ".gantt-mobile-list article" : ".gantt-row",
        )
        .first()
        .waitFor();
      await width();
      if (view === "Гантт" && !mobile) {
        const jump = page.getByRole("button", { name: /^Показать период задачи/ }).first();
        await expect(jump).toBeVisible();
        const from = page.getByLabel("Начало шкалы Гантта"),
          before = await from.inputValue();
        await jump.click();
        expect(await from.inputValue()).not.toBe(before);
        await expect(page.locator(".gantt-bar").first()).toBeVisible();
        await expect(page.locator(".gantt-bar").first()).toHaveText("");
      }
      await page.screenshot({
        path: `${output}/${mode}-${view === "Календарь" ? "calendar" : "gantt"}.png`,
        animations: "disabled",
      });
    }
    expect(errors).toEqual([]);
    console.log(
      `PASS ${mode}: no F032 UI/API, save visible before/after scroll, cancel retains source, compact checklist keyboard/touch menu, board/calendar/Gantt no page overflow`,
    );
  } finally {
    await browser.close();
  }
}
