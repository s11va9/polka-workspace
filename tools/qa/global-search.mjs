// Live LAN search uses the existing Alice example; never creates or edits source objects.
import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { qaOrigin } from "./origin.mjs";
const origin = qaOrigin();
const output = process.env.POLKA_QA_OUTPUT ?? "/workspace/.local/evidence";
if (!process.env.POLKA_DEMO_PASSWORD) throw new Error("Provide local demo credentials");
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
  try {
    if (mobile) await page.addInitScript(() => localStorage.setItem("polka.theme", "dark"));
    await page.goto(origin);
    await page.getByRole("button", { name: "Войти в ПОЛКУ" }).click();
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill(process.env.POLKA_DEMO_PASSWORD);
    await page.locator("#kc-login").click();
    await page.getByTestId("working-shell").waitFor();
    const projectName = process.env.POLKA_QA_PROJECT_NAME ?? "ПОЛКА — эталонный проект";
    if (mobile) await page.getByRole("button", { name: "Открыть навигацию" }).click();
    await page.getByRole("button", { name: projectName, exact: true }).click();
    await expect(page.getByRole("heading", { name: projectName, exact: true })).toBeVisible();

    await page.keyboard.press("Control+k");
    const palette = page.locator(".polka-search"),
      input = page.getByRole("combobox", { name: "Поиск по полке" });
    await input.fill("ПОЛКА");
    await expect(palette.getByRole("option").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({
      path: output + `/LAN-search-${mobile ? "mobile-dark" : "desktop"}.png`,
      fullPage: true,
    });
    await palette.getByRole("button", { name: "Документы", exact: true }).click();
    await expect(palette.getByRole("option").first()).toBeVisible();
    await palette.getByRole("option").first().click();
    await expect(page).toHaveURL(/page=/);
    await page.keyboard.press("Control+k");
    await input.fill("PLK-67");
    await expect(palette.getByRole("option").first()).toBeVisible();
    await input.press("ArrowDown");
    await input.press("Enter");
    await page.getByTestId("task-card-panel").waitFor();
    await expect(page).toHaveURL(/task=PLK-67/);
    expect(errors).toEqual([]);
    console.log(
      JSON.stringify({
        mode: mobile ? "touch/dark" : "desktop/keyboard",
        search: "PASS",
        document: "PASS",
        taskKey: "PASS",
        overflow: false,
        pageErrors: 0,
      }),
    );
  } finally {
    await context.close();
    await browser.close();
  }
}
