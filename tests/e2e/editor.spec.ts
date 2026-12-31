import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { signIn } from "../sign-in.js";
import { FIXTURES } from "../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
test("block editor uses slash keyboard, editable table and typed sections and reloads durable content", async ({
  page,
}) => {
  let id: string | null = null;
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Новая страница" });
    await dialog.getByLabel("Название страницы").fill("Редактор " + Date.now());
    await dialog.getByRole("button", { name: "Создать страницу", exact: true }).click();
    const text = page.getByRole("textbox", { name: "Содержимое документа" });
    await expect(text).toBeVisible();
    id = new URL(page.url()).searchParams.get("page");
    await text.fill("/Заголовок 2");
    await expect(page.getByRole("listbox", { name: "Блоки документа" })).toBeVisible();
    await text.press("Enter");
    await page.keyboard.type("Принципы команды");
    await expect(text.locator("h2")).toHaveText("Принципы команды");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Обсуждение");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Результат");
    const heading = text.locator("h2");
    await heading.hover();
    const handle = page.getByRole("button", { name: "Перетащить блок" });
    await expect(handle).toBeVisible();
    const last = text.locator(":scope > p").last();
    await handle.dragTo(last, { targetPosition: { x: 20, y: 20 } });
    await expect
      .poll(() => heading.evaluate((element) => Array.from(element.parentElement!.children).indexOf(element)))
      .toBeGreaterThan(0);
    await heading.click();

    await page.getByRole("button", { name: "Вставить блок" }).click();
    await page.getByRole("menuitem", { name: "Таблица", exact: true }).click();
    await expect(text.locator("table")).toHaveCount(1);
    await expect(text.locator("tr")).toHaveCount(3);
    await text.locator("td").first().click();
    await page.keyboard.type("Согласовано");
    await page.getByRole("button", { name: "+ Строка", exact: true }).click();
    await expect(text.locator("tr")).toHaveCount(4);
    await page.getByRole("button", { name: "+ Столбец", exact: true }).click();
    await expect(text.locator("tr").first().locator("th,td")).toHaveCount(4);
    await expect(
      page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
    ).toHaveText("Сохранено");
    await page.reload();
    await expect(text.locator("h2")).toHaveText("Принципы команды");
    await expect(text.locator("table")).toContainText("Согласовано");
    await expect(text.locator("tr")).toHaveCount(4);
    await text.locator("td p").last().click();
    await page.getByRole("button", { name: "Вставить блок" }).click();
    await page.getByRole("menuitem", { name: "Чек-лист", exact: true }).click();
    await text.getByRole("checkbox").first().check();
    await expect(text.getByRole("checkbox").first()).toBeChecked();
    await text.locator("h2").click();
    await page.getByRole("button", { name: "Вставить блок" }).click();
    await page.getByRole("menuitem", { name: "Выноска", exact: true }).click();
    const callout = text.locator(":scope > aside[data-callout]");
    await expect(callout).toContainText("Принципы команды");
    const blockId = await callout.getAttribute("data-block-id");
    expect(blockId).toBeTruthy();
    const position = await callout.evaluate((element) =>
      Array.from(element.parentElement!.children).indexOf(element),
    );
    await page.getByRole("button", { name: "Переместить блок вниз", exact: true }).click();
    expect(
      await callout.evaluate((element) => Array.from(element.parentElement!.children).indexOf(element)),
    ).toBe(position + 1);
    expect(await callout.getAttribute("data-block-id")).toBe(blockId);
    await callout.locator("h2").click();
    await page.getByRole("button", { name: "Вставить блок" }).click();
    await page.getByRole("menuitem", { name: "Сворачиваемый раздел", exact: true }).click();
    await expect(text.locator("[data-type=details]")).toHaveCount(1);
    await expect(
      page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
    ).toHaveText("Сохранено");
    await page.reload();
    await expect(text.locator("[data-type=details]")).toHaveCount(1);
    await expect(text.getByRole("checkbox").first()).toBeChecked();
    await expect(text.locator("table")).toContainText("Согласовано");
    await text.getByRole("button", { name: "Развернуть раздел" }).click();
    await expect(text.locator("h2")).toBeVisible();
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    const identities = await text
      .locator("[data-block-id]")
      .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-block-id")));
    expect(identities.every(Boolean)).toBe(true);
    expect(new Set(identities).size).toBe(identities.length);
    await page.reload();
    await expect(text.locator("[data-block-id]")).toHaveCount(identities.length);
    expect(
      (
        await text
          .locator("[data-block-id]")
          .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-block-id")))
      ).sort(),
    ).toEqual(identities.sort());
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: ".local/evidence/F023-editor-mobile.png", fullPage: true });
  } finally {
    await page.goto("about:blank").catch(() => {});
    if (id) {
      await db.query("DELETE FROM personal_items WHERE kind='page' AND target_id=$1", [id]);
      await db.query("DELETE FROM document_updates WHERE document_id=$1", [id]);
      await db.query("DELETE FROM pages WHERE id=$1 AND owner_id=$2", [id, FIXTURES.alice]);
    }
  }
});
