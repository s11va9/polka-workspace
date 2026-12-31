import { usePageAction } from "./page-tools.js";
import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { signIn } from "../sign-in.js";
import { FIXTURES } from "../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
test.afterAll(() => db.end());
test("database typed table, uncertain create retry, stable schema, record editor and mobile", async ({
  page,
}) => {
  const marker = "Реестр F026 " + Date.now();
  let source: string | undefined;
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    let dialog = page.getByRole("dialog", { name: "Новая страница" });
    await dialog.getByLabel("Название страницы").fill(marker);
    await dialog.getByRole("button", { name: "Создать страницу", exact: true }).click();
    await expect(page.getByRole("heading", { name: marker, exact: true })).toBeVisible();
    source = new URL(page.url()).searchParams.get("page")!;
    await usePageAction(page, "Реестры и представления");
    await page.getByRole("button", { name: "Новый реестр", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Новый реестр" });
    await dialog.getByLabel("Название реестра").fill("Материалы");
    await dialog.getByRole("button", { name: "Создать реестр", exact: true }).click();
    await expect(page.getByLabel("Выбрать реестр")).toContainText("Материалы");
    await page.getByRole("button", { name: "Поля и настройки", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Поля и настройки реестра" });
    await dialog.getByLabel("Название поля", { exact: true }).fill("Стоимость");
    await dialog.getByLabel("Тип поля").selectOption("number");
    await dialog.getByRole("button", { name: "Добавить поле", exact: true }).click();
    await expect(dialog.getByRole("button", { name: /Стоимость.*Число/ })).toBeVisible();
    await dialog.getByLabel("Название поля", { exact: true }).fill("Этап");
    await dialog.getByLabel("Тип поля").selectOption("select");
    await expect(dialog.getByLabel("Тип поля")).toHaveValue("select");
    await expect(dialog.getByLabel("Варианты, по одному в строке")).toBeVisible();
    await dialog.getByLabel("Варианты, по одному в строке").fill("Идея\nГотово");
    await dialog.getByRole("button", { name: "Добавить поле", exact: true }).click();
    await expect(dialog.getByRole("button", { name: /Этап.*Выбор/ })).toBeVisible();
    await page.keyboard.press("Escape");
    const commands: unknown[] = [];
    let lose = true;
    await page.route("**/api/v1/databases/*/records", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      commands.push(route.request().postDataJSON());
      if (lose) {
        lose = false;
        const accepted = await route.fetch();
        expect(accepted.status()).toBe(201);
        return route.abort("failed");
      }
      return route.continue();
    });
    await page.getByRole("button", { name: "Новая запись", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Новая запись" });
    await dialog.getByLabel("Название записи", { exact: true }).fill("Документация проекта");
    await dialog.getByLabel("Стоимость", { exact: true }).fill("125.5");
    await dialog.getByLabel("Этап", { exact: true }).selectOption({ label: "Идея" });
    await dialog.getByRole("button", { name: "Создать запись", exact: true }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(dialog.getByLabel("Название записи")).toBeDisabled();
    await dialog.getByRole("button", { name: "Повторить создание", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    await page.unroute("**/api/v1/databases/*/records");
    const section = page.getByRole("region", { name: "Реестры страницы" });
    await expect(section.getByRole("button", { name: "Документация проекта", exact: true })).toBeVisible();
    await expect(section.getByRole("cell").filter({ hasText: /^125\.5$/ })).toBeVisible();
    await page.getByRole("button", { name: "Изменить Стоимость: Документация проекта", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Стоимость", exact: true });
    await dialog.getByLabel("Стоимость", { exact: true }).fill("200");
    await dialog.getByRole("button", { name: "Сохранить значение", exact: true }).click();
    await expect(section.getByRole("cell").filter({ hasText: /^200$/ })).toBeVisible();
    await page.getByRole("button", { name: "Поля и настройки", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Поля и настройки реестра" });
    await dialog.getByRole("button", { name: /Стоимость.*Число/ }).click();
    const field = page.getByRole("dialog", { name: "Изменить поле", exact: true });
    await field.getByLabel("Название поля", { exact: true }).fill("Бюджет");
    await field.getByLabel("Скрыть поле", { exact: true }).check();
    await expect(field.getByRole("button", { name: "Сохранить поле", exact: true })).toBeDisabled();
    await field.getByLabel(/Подтверждаю скрытие/).check();
    await field.getByRole("button", { name: "Сохранить поле", exact: true }).click();
    await expect(field).toHaveCount(0);
    await dialog.getByRole("button", { name: /Бюджет.*Число/ }).click();
    const restore = page.getByRole("dialog", { name: "Изменить поле", exact: true });
    await restore.getByLabel("Скрыть поле", { exact: true }).uncheck();
    await restore.getByRole("button", { name: "Сохранить поле", exact: true }).click();
    await expect(restore).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(section.getByRole("columnheader", { name: /Бюджет/ })).toBeVisible();
    await expect(section.getByRole("cell").filter({ hasText: /^200$/ })).toBeVisible();
    await section.getByRole("button", { name: "Документация проекта", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Документация проекта", exact: true });
    const editor = dialog.getByRole("textbox", { name: "Содержимое документа" });
    await expect(editor).toBeVisible();
    await editor.fill("Содержимое страницы записи");
    await expect(dialog.getByText("Сохранено", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(section).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    const compact = section.getByRole("button", { name: "Компактный вид", exact: true });
    await expect(compact).toHaveAttribute("aria-pressed", "true");
    const table = section.getByLabel("Таблица реестра");
    expect(await table.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: ".local/evidence/F026-mobile.png", fullPage: true });
    await compact.click();
    await expect(compact).toHaveAttribute("aria-pressed", "false");
    expect(await table.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: ".local/evidence/F026-table.png", fullPage: true });
    const count = (
      await db.query(
        "SELECT count(*)::int AS n FROM database_records r JOIN databases d ON d.id=r.database_id WHERE d.source_page_id=$1",
        [source],
      )
    ).rows[0].n;
    expect(count).toBe(1);
    await page.reload();
    await expect(section.getByLabel("Выбрать реестр")).toHaveValue(
      new URL(page.url()).searchParams.get("item")!,
    );
    await expect(section.getByRole("cell").filter({ hasText: /^200$/ })).toBeVisible();
    await section.getByRole("button", { name: "Документация проекта", exact: true }).click();
    await expect(
      page
        .getByRole("dialog", { name: "Документация проекта", exact: true })
        .getByRole("textbox", { name: "Содержимое документа" }),
    ).toContainText("Содержимое страницы записи");
  } finally {
    if (source) {
      const ids = (
        await db.query("SELECT id FROM pages WHERE (id=$1 OR parent_id=$1) AND owner_id=$2", [
          source,
          FIXTURES.alice,
        ])
      ).rows.map((r) => r.id);
      await db.query("DELETE FROM document_updates WHERE document_id=ANY($1::uuid[])", [ids]);
      await db.query("DELETE FROM document_checkpoints WHERE page_id=ANY($1::uuid[])", [ids]);
      await db.query("DELETE FROM personal_items WHERE kind='page' AND target_id=ANY($1::uuid[])", [ids]);
      await db.query("DELETE FROM pages WHERE id=ANY($1::uuid[])", [ids]);
    }
  }
});
