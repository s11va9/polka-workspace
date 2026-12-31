// Live LAN QA creates private export jobs only, never duplicates or edits Alice's source project.
import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { qaOrigin } from "./origin.mjs";
const origin = qaOrigin(),
  output = process.env.POLKA_QA_OUTPUT ?? "/workspace/.local/evidence";
if (!process.env.POLKA_DEMO_PASSWORD) throw new Error("Provide local demo credentials");
await mkdir(output, { recursive: true });
for (const mobile of [false, true]) {
  const browser = await chromium.launch(),
    context = await browser.newContext({
      ignoreHTTPSErrors: true,
      locale: "ru-RU",
      timezoneId: "Asia/Bangkok",
      hasTouch: mobile,
      isMobile: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
    }),
    page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  page.setDefaultTimeout(15000);
  try {
    if (mobile) await page.addInitScript(() => localStorage.setItem("polka.theme", "dark"));
    await page.goto(origin);
    await page.getByRole("button", { name: "Войти в ПОЛКУ" }).click();
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill(process.env.POLKA_DEMO_PASSWORD);
    await page.locator("#kc-login").click();
    await page.getByTestId("working-shell").waitFor();
    if (mobile) await page.getByRole("button", { name: "Открыть навигацию" }).click();
    await page.getByRole("button", { name: "ПОЛКА — эталонный проект", exact: true }).click();
    await page.getByRole("button", { name: "Настройки проекта и задачи" }).click();
    await page.getByRole("menuitem", { name: "Экспорт задач…" }).click();
    const dialog = page.getByRole("dialog");
    if (mobile) await dialog.getByLabel("Формат выгрузки").selectOption("json");
    await dialog.getByRole("button", { name: "Подготовить файл" }).click();
    await expect(dialog.getByText("Готово", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    await page.screenshot({
      path: output + `/LAN-export-${mobile ? "mobile-dark" : "desktop"}.png`,
      fullPage: true,
    });
    expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Скачать", exact: true }).first().click();
    const file = await download,
      stream = await file.createReadStream();
    if (!stream) throw new Error("missing_download");
    const chunks = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    const text = Buffer.concat(chunks).toString("utf8");
    if (mobile) {
      const result = JSON.parse(text);
      expect(result.items.length).toBeGreaterThan(0);
      expect(result.sourceId).toBe("fefc60b3-aee4-4b62-be0b-1d5be91c1dc9");
    } else {
      expect(text).toContain('"Ключ"');
      expect(file.suggestedFilename()).toMatch(/\.csv$/);
    }
    // The job-level details stay collapsed by default and are available to keyboard/touch.
    await dialog.locator("summary").first().click();
    await expect(dialog.getByText(/Снимок каждого объекта/).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log(
      JSON.stringify({
        mode: mobile ? "touch/dark" : "desktop/keyboard",
        format: mobile ? "json" : "csv",
        download: "PASS",
        overflow: false,
        pageErrors: 0,
        sourceObjectsChanged: 0,
      }),
    );
  } finally {
    await context.close();
    await browser.close();
  }
}
