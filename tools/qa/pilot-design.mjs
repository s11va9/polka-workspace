// Read-only live design check on the existing Alice example; no tasks or documents are created.
import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { qaOrigin } from "./origin.mjs";
const origin = qaOrigin();
const output = process.env.POLKA_QA_OUTPUT;
const taskRef = process.env.POLKA_QA_TASK_REF;
if (!output || !taskRef || !process.env.POLKA_DEMO_PASSWORD)
  throw new Error("Provide the QA output directory, task reference and local demo credentials");
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    locale: "ru-RU",
    viewport: { width: 1440, height: 960 },
  });
  const page = await context.newPage();
  await page.goto(origin + "/?task=" + encodeURIComponent(taskRef));
  await page.getByRole("button", { name: "Войти в ПОЛКУ" }).click();
  await page.locator("#username").waitFor();
  await page.screenshot({ path: output + "/login.png", animations: "disabled" });
  await page.locator("#username").fill("alice");
  await page.locator("#password").fill(process.env.POLKA_DEMO_PASSWORD);
  await page.locator("#kc-login").click();
  await page.getByTestId("working-shell").waitFor();
  const panel = page.getByTestId("task-card-panel");
  await panel.getByRole("textbox", { name: "Название задачи" }).waitFor();
  await panel.getByText("Настройки и история", { exact: true }).click();
  for (const name of ["Настройки задачи", "История задачи", "Архив и удаление"])
    await expect(panel.getByRole("region", { name, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
  const card = page.locator(".shell-task-card").filter({ hasText: "Довести интерфейс" }).first();
  await expect(card).toBeVisible();
  await card.hover();
  const plus = card.getByRole("button", { name: /^Прикрепить стикер:/ });
  await expect(plus).toHaveCSS("opacity", "1");
  // Wait for the small scale transition through its resulting geometry, not a timer.
  await expect
    .poll(() =>
      plus.evaluate((b) => {
        const r = b.getBoundingClientRect(),
          s = b.querySelector("svg").getBoundingClientRect();
        return Math.max(
          Math.abs(s.x + s.width / 2 - r.x - r.width / 2),
          Math.abs(s.y + s.height / 2 - r.y - r.height / 2),
        );
      }),
    )
    .toBeLessThanOrEqual(0.5);
  const rows = await page.locator(".shell-task-card").evaluateAll((cards) =>
    cards.flatMap((c) => {
      const date = c.querySelector(".shell-task-due"),
        bottom = c.querySelector(".shell-task-bottom");
      if (!date || !bottom || !date.textContent.trim()) return [];
      const d = date.getBoundingClientRect(),
        b = bottom.getBoundingClientRect();
      return [{ dateAtStart: Math.abs(d.x - b.x) < 1, footerHeight: b.height }];
    }),
  );
  expect(rows.length).toBeGreaterThan(3);
  expect(rows.every((r) => r.dateAtStart)).toBe(true);
  await plus.click();
  await expect(page.getByRole("menuitem", { name: "Срок", exact: true })).toBeVisible();
  await page.screenshot({ path: output + "/board-sticker.png", animations: "disabled" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Сменить тему", exact: true }).click();
  await expect(page.getByTestId("working-shell")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({ path: output + "/board-dark.png", animations: "disabled" });
  await page.getByRole("button", { name: "Сменить тему", exact: true }).click();
  await page.getByRole("button", { name: "Гантт", exact: true }).click();
  await page.getByRole("button", { name: "Дни", exact: true }).click();
  const ticks = page.locator(".gantt-scale span");
  await expect(ticks.first()).toHaveText(/^\d{2}\.\d{2}$/);
  expect((await ticks.allTextContents()).every((t) => /^\d{2}\.\d{2}$/.test(t))).toBe(true);
  await page.screenshot({ path: output + "/gantt-days.png", animations: "disabled" });
  console.log(
    JSON.stringify({
      cardDateAlignment: rows.length,
      plusCentreTolerancePx: 0.5,
      stickerMenu: true,
      settingsGroups: 3,
      darkTheme: true,
      ganttDayFormat: "DD.MM",
      exampleDuplicated: false,
    }),
  );
} finally {
  await browser.close();
}
