import { usePageAction } from "./page-tools.js";
import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { signIn } from "../sign-in.js";
import { FIXTURES } from "../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("Escape closes the template picker before the new page dialog", async ({ page }) => {
  await page.goto("/");
  await signIn(page, "alice");
  await page.getByRole("button", { name: "База знаний", exact: true }).click();
  const trigger = page.getByRole("button", { name: "Новая страница", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Новая страница" });
  const title = dialog.getByLabel("Название страницы");
  await title.fill("План переезда");
  await dialog.getByLabel("Шаблон страницы").click();
  await expect(dialog.locator("select:open")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog.locator("select:open")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(title).toHaveValue("План переезда");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("knowledge library creates nested personal pages, changes cover, navigates and fits mobile", async ({
  page,
}) => {
  const marker = "База знаний " + Date.now(),
    ids: string[] = [];
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    let dialog = page.getByRole("dialog", { name: "Новая страница" });
    const creates: unknown[] = [];
    let loseFirst = true;
    await page.route("**/api/v1/pages", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      creates.push(route.request().postDataJSON());
      if (loseFirst) {
        loseFirst = false;
        const accepted = await route.fetch();
        expect(accepted.status()).toBe(201);
        return route.abort("failed");
      }
      return route.continue();
    });
    await dialog.getByLabel("Название страницы").fill(marker);
    await dialog.getByRole("button", { name: "Создать страницу", exact: true }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Новая страница" });
    await expect(dialog.getByLabel("Название страницы")).toHaveValue(marker);
    await dialog.getByRole("button", { name: "Повторить создание", exact: true }).click();
    await expect(page.getByRole("heading", { name: marker, exact: true })).toBeVisible();
    expect(creates).toHaveLength(2);
    expect(creates[1]).toEqual(creates[0]);
    expect(
      (
        await db.query("SELECT count(*)::int AS n FROM pages WHERE title=$1 AND owner_id=$2", [
          marker,
          FIXTURES.alice,
        ])
      ).rows[0].n,
    ).toBe(1);
    await page.unroute("**/api/v1/pages");
    ids.push(new URL(page.url()).searchParams.get("page")!);
    await page.getByRole("textbox", { name: "Содержимое документа" }).fill("Сохраняем знания вместе");
    await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
    await usePageAction(page, "Настройки страницы");
    dialog = page.getByRole("dialog", { name: "Настройки страницы" });
    await dialog.getByLabel("Иконка страницы").selectOption("book");
    await dialog.getByLabel("Обложка страницы").selectOption("forest");
    await dialog.getByRole("button", { name: "Сохранить оформление", exact: true }).click();
    await expect(page.getByLabel("Лес", { exact: true })).toBeVisible();
    await usePageAction(page, "Создать вложенную страницу");
    dialog = page.getByRole("dialog", { name: "Вложенная страница" });
    await dialog.getByLabel("Название страницы").fill("Правила команды");
    await dialog.getByRole("button", { name: "Создать страницу", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Правила команды", exact: true })).toBeVisible();
    ids.push(new URL(page.url()).searchParams.get("page")!);
    await page.getByRole("button", { name: "Страницы", exact: true }).click();
    await page.getByRole("button", { name: "Раскрыть " + marker, exact: true }).click();
    await expect(page.locator(".page-tree-title").filter({ hasText: "Правила команды" })).toBeVisible();
    await page.getByRole("button", { name: "К родительской странице", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Содержимое документа" })).toContainText(
      "Сохраняем знания вместе",
    );
    await page.screenshot({ path: ".local/evidence/F022-pages-desktop.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const reader = await page.locator(".page-reader").boundingBox();
    expect(reader?.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await usePageAction(page, "Настройки страницы");
    dialog = page.getByRole("dialog", { name: "Настройки страницы" });
    expect((await dialog.boundingBox())?.width).toBeLessThanOrEqual(390);
    await dialog.getByRole("button", { name: "Сохранить оформление", exact: true }).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole("button", { name: "Сохранить оформление", exact: true })).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Настройки страницы", exact: true })).toBeFocused();
    await page.screenshot({ path: ".local/evidence/F022-pages-mobile.png", fullPage: true });
  } finally {
    await page.goto("about:blank");
    const known = (
      await db.query("SELECT id FROM pages WHERE owner_id=$1 AND (title=$2 OR parent_id=ANY($3::uuid[]))", [
        FIXTURES.alice,
        marker,
        ids,
      ])
    ).rows.map((r: { id: string }) => r.id);
    const cleanup = [...new Set([...known, ...ids])];
    await db.query("DELETE FROM personal_items WHERE kind='page' AND target_id=ANY($1::uuid[])", [cleanup]);
    await db.query("DELETE FROM document_updates WHERE document_id=ANY($1::uuid[])", [cleanup]);
    await db.query("DELETE FROM pages WHERE id=ANY($1::uuid[])", [cleanup]);
  }
});
