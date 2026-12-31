import { usePageAction } from "./page-tools.js";
import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
test("builtin page becomes a personal reusable template; lost create response retries exact intent", async ({
  page,
}) => {
  const ids: string[] = [];
  const stamp = Date.now(),
    source = "Встреча " + stamp,
    target = "Копия встречи " + stamp,
    name = "Шаблон встречи " + stamp;
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    const create = page.getByRole("dialog", { name: "Новая страница" });
    await create.getByLabel("Название страницы").fill(source);
    await create.getByLabel("Шаблон страницы").selectOption("builtin:meeting");
    await create.getByRole("button", { name: "Создать страницу", exact: true }).click();
    const text = page.getByRole("textbox", { name: "Содержимое документа" });
    await expect(text).toContainText("Повестка");
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    ids.push(new URL(page.url()).searchParams.get("page")!);
    await usePageAction(page, "Шаблон");
    const save = page.getByRole("dialog", { name: "Сохранить шаблон" });
    await save.getByLabel("Название шаблона").fill(name);
    await save.getByRole("button", { name: "Сохранить шаблон", exact: true }).click();
    await expect(save).not.toBeVisible();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    await create.getByLabel("Название страницы").fill(target);
    await create.getByLabel("Шаблон страницы").selectOption({ label: name });
    let lost = false;
    await page.route("**/pages/from-template", async (route) => {
      if (!lost) {
        lost = true;
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    });
    await create.getByRole("button", { name: "Создать страницу", exact: true }).click();
    await expect(create.getByRole("button", { name: "Повторить создание" })).toBeVisible();
    await create.getByRole("button", { name: "Повторить создание" }).click();
    await expect(create).not.toBeVisible();
    await expect(text).toContainText("Повестка");
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    ids.push(new URL(page.url()).searchParams.get("page")!);
    expect(new Set(ids).size).toBe(2);
    expect(
      Number((await db.query("SELECT count(*) FROM pages WHERE title=$1", [target])).rows[0].count),
    ).toBe(1);
    await usePageAction(page, "Шаблон");
    await save.getByLabel("Название шаблона").fill("Следующая ревизия");
    await expect(save.getByRole("button", { name: "Сохранить шаблон", exact: true })).toBeEnabled();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(async () => {
      const b = await save.boundingBox();
      expect(b?.x).toBeGreaterThanOrEqual(0);
      expect((b?.x ?? 0) + (b?.width ?? 0)).toBeLessThanOrEqual(390);
      expect(await save.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }).toPass({ timeout: 2000 });
    await page.screenshot({ path: ".local/evidence/F024-templates-mobile.png", fullPage: true });
  } finally {
    await page.goto("about:blank").catch(() => {});
    const rows = (
      await db.query<{ id: string }>("SELECT id FROM pages WHERE title=ANY($1::text[])", [[source, target]])
    ).rows.map((r) => r.id);
    if (rows.length) {
      await db.query("DELETE FROM document_templates WHERE page_id=ANY($1::uuid[])", [rows]);
      await db.query("DELETE FROM document_snapshots WHERE page_id=ANY($1::uuid[])", [rows]);
      await db.query("DELETE FROM personal_items WHERE target_id=ANY($1::uuid[])", [rows]);
      await db.query("DELETE FROM document_updates WHERE document_id=ANY($1::uuid[])", [rows]);
      await db.query("DELETE FROM pages WHERE id=ANY($1::uuid[])", [rows]);
    }
  }
});
