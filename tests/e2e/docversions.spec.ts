import { usePageAction } from "./page-tools.js";
import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
test("personal page snapshot survives lost response and history preview restores text without duplicate version", async ({
  page,
}) => {
  let id: string | null = null;
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    const create = page.getByRole("dialog", { name: "Новая страница" });
    await create.getByLabel("Название страницы").fill("Версии " + Date.now());
    await create.getByRole("button", { name: "Создать страницу", exact: true }).click();
    const text = page.getByRole("textbox", { name: "Содержимое документа" });
    await expect(text).toBeVisible();
    id = new URL(page.url()).searchParams.get("page");
    await text.fill("Согласованный вариант");
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    await usePageAction(page, "История");
    const dialog = page.getByRole("dialog", { name: "История страницы" });
    await dialog.getByLabel("Название версии").fill("Решение команды");
    let lost = false;
    await page.route("**/versions/commands", async (route) => {
      if (!lost) {
        lost = true;
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    });
    await dialog.getByRole("button", { name: "Сохранить версию", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Повторить действие" })).toBeVisible();
    await dialog.getByRole("button", { name: "Повторить действие" }).click();
    await expect(dialog.getByRole("button", { name: /^Решение команды/ })).toBeVisible();
    expect(
      Number(
        (await db.query("SELECT count(*) FROM document_snapshots WHERE page_id=$1", [id])).rows[0].count,
      ),
    ).toBe(1);
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole("button", { name: "История", exact: true })).toBeFocused();
    await text.fill("Изменённый вариант");
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    await usePageAction(page, "История");
    await dialog.getByRole("button", { name: /^Решение команды/ }).click();
    await expect(dialog.getByRole("document", { name: "Предпросмотр версии" })).toContainText(
      "Согласованный вариант",
    );
    await dialog.getByRole("button", { name: "Восстановить эту версию" }).click();
    await dialog.getByRole("button", { name: "Подтвердить восстановление" }).click();
    await expect(dialog.getByRole("button", { name: "Подтвердить восстановление" })).not.toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(text).toHaveText("Согласованный вариант");
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    expect(
      Number(
        (await db.query("SELECT count(*) FROM document_snapshots WHERE page_id=$1", [id])).rows[0].count,
      ),
    ).toBe(3);
    await usePageAction(page, "История");
    await dialog.getByRole("button", { name: /^Решение команды/ }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(dialog).toBeVisible();
    await expect(async () => {
      const bounds = await dialog.boundingBox();
      expect(bounds?.x).toBeGreaterThanOrEqual(0);
      expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(390);
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }).toPass({ timeout: 2000 });
    await page.screenshot({ path: ".local/evidence/F024-versions-mobile.png", fullPage: true });
  } finally {
    await page.goto("about:blank").catch(() => {});
    if (id) {
      await db.query("DELETE FROM document_snapshots WHERE page_id=$1", [id]);
      await db.query("DELETE FROM personal_items WHERE target_id=$1", [id]);
      await db.query("DELETE FROM document_updates WHERE document_id=$1", [id]);
      await db.query("DELETE FROM pages WHERE id=$1", [id]);
    }
  }
});
