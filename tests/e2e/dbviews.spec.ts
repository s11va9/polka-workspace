import { usePageAction } from "./page-tools.js";
import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { signIn } from "../sign-in.js";
import { FIXTURES } from "../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
test.afterAll(() => db.end());
test("shared database source, three layouts, independent saved filters, linked edit and mobile", async ({
  page,
}) => {
  const stamp = Date.now(),
    pages: string[] = [];
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    const newPage = async (title: string) => {
      await page.getByRole("button", { name: "Новая страница", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Новая страница" });
      await dialog.getByLabel("Название страницы").fill(title);
      await dialog.getByRole("button", { name: "Создать страницу", exact: true }).click();
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      const id = new URL(page.url()).searchParams.get("page")!;
      pages.push(id);
      return id;
    };
    const source = await newPage("Источник F027 " + stamp);
    await expect(page.getByRole("region", { name: "Реестры страницы" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Представления реестров" })).toHaveCount(0);
    await usePageAction(page, "Реестры и представления");
    await page.getByRole("button", { name: "Новый реестр", exact: true }).click();
    let dialog = page.getByRole("dialog", { name: "Новый реестр" });
    await dialog.getByLabel("Название реестра").fill("Материалы проекта");
    await dialog.getByRole("button", { name: "Создать реестр", exact: true }).click();
    const bases = page.getByRole("region", { name: "Реестры страницы" }),
      views = page.getByRole("region", { name: "Представления реестров" });
    await expect(bases.getByLabel("Выбрать реестр")).toContainText("Материалы проекта");
    await bases.getByRole("button", { name: "Поля и настройки", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Поля и настройки реестра" });
    await dialog.getByLabel("Название поля", { exact: true }).fill("Оценка");
    await dialog.getByLabel("Тип поля").selectOption("number");
    await dialog.getByRole("button", { name: "Добавить поле", exact: true }).click();
    await expect(dialog.getByRole("button", { name: /Оценка.*Число/ })).toBeVisible();
    await dialog.getByLabel("Название поля", { exact: true }).fill("Ответственный");
    await dialog.getByLabel("Тип поля").selectOption("person");
    await dialog.getByRole("button", { name: "Добавить поле", exact: true }).click();
    await expect(dialog.getByRole("button", { name: /Ответственный.*Человек/ })).toBeVisible();
    await page.keyboard.press("Escape");
    for (const [title, number] of [
      ["Идея А", "10"],
      ["Идея Б", "20"],
    ]) {
      await bases.getByRole("button", { name: "Новая запись", exact: true }).click();
      dialog = page.getByRole("dialog", { name: "Новая запись" });
      await dialog.getByLabel("Название записи", { exact: true }).fill(title!);
      await dialog.getByLabel("Оценка", { exact: true }).fill(number!);
      if (title === "Идея Б")
        await dialog.getByLabel("Ответственный", { exact: true }).selectOption({ label: "Вы" });
      await dialog.getByRole("button", { name: "Создать запись", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
    const databaseId = (await db.query("SELECT id FROM databases WHERE source_page_id=$1", [source])).rows[0]
      .id as string;
    const newView = async (title: string, layout = "table") => {
      await views.getByRole("button", { name: "Добавить представление", exact: true }).click();
      const d = page.getByRole("dialog", { name: "Новое представление" });
      await d.getByLabel("Название представления").fill(title);
      await d.getByRole("textbox", { name: "Поиск реестра" }).fill("Источник F027 " + stamp);
      await d.getByRole("radio", { name: /Материалы проекта/ }).check();
      await d.getByLabel("Вид представления").selectOption(layout);
      await d.getByRole("button", { name: "Создать представление", exact: true }).click();
      await expect(d).toHaveCount(0);
      await expect(views.getByRole("button", { name: "Идея Б", exact: true })).toBeVisible();
    };
    await page.getByRole("button", { name: "Представления", exact: true }).click();
    await newView("Избранные идеи");
    await expect(views.getByRole("button", { name: "Идея А", exact: true })).toBeVisible();
    await views.getByRole("button", { name: "Список", exact: true }).click();
    await expect(views.getByLabel("Список реестра")).toBeVisible();
    await views.getByRole("button", { name: "Галерея", exact: true }).click();
    await expect(views.getByLabel("Галерея реестра")).toBeVisible();
    await views.getByRole("button", { name: "Фильтры", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Фильтры представления" });
    await dialog.getByRole("button", { name: "Добавить условие", exact: true }).click();
    await dialog.getByLabel("Оператор условия 1").selectOption("gte");
    await dialog.getByLabel("Оценка", { exact: true }).fill("15");
    await dialog.getByRole("button", { name: "Добавить условие", exact: true }).click();
    await dialog.getByLabel("Поле условия 2").selectOption({ label: "Ответственный" });
    await dialog.getByRole("combobox", { name: "Ответственный", exact: true }).selectOption({ label: "Вы" });
    await dialog.getByRole("button", { name: "Добавить сортировку", exact: true }).click();
    await dialog.getByLabel("Направление сортировки 1").selectOption("desc");
    await dialog.getByRole("button", { name: "Применить фильтры", exact: true }).click();
    await expect(views.getByRole("button", { name: "Идея А", exact: true })).toHaveCount(0);
    await expect(views.getByRole("button", { name: "Идея Б", exact: true })).toBeVisible();
    await views.getByRole("button", { name: "Настройки представления", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Настройки представления" });
    await dialog.getByRole("button", { name: "Сохранить представление", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await newView("Все идеи", "list");
    await expect(views.getByRole("button", { name: "Идея А", exact: true })).toBeVisible();
    await newPage("Связанные материалы F027 " + stamp);
    await usePageAction(page, "Реестры и представления");
    await page.getByRole("button", { name: "Представления", exact: true }).click();
    await newView("Связанный реестр", "gallery");
    await expect(views.getByText(/связанное представление/)).toBeVisible();
    await views.getByRole("button", { name: "Изменить Оценка: Идея Б", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Оценка", exact: true });
    await dialog.getByLabel("Оценка", { exact: true }).fill("25");
    await dialog.getByRole("button", { name: "Сохранить значение", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(views.getByRole("button", { name: "Изменить Оценка: Идея Б", exact: true })).toHaveText(
      "25",
    );
    expect(
      Number(
        (await db.query("SELECT count(*) FROM database_records WHERE database_id=$1", [databaseId])).rows[0]
          .count,
      ),
    ).toBe(2);
    await views.getByRole("button", { name: "Идея Б", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Идея Б", exact: true });
    await expect(dialog.getByText("25", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Содержимое документа" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: ".local/evidence/F027-gallery.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await page.screenshot({ path: ".local/evidence/F027-mobile.png", fullPage: true });
    const linkedURL = page.url();
    await page.reload();
    await expect(page.getByLabel("Выбрать представление")).toHaveValue(
      new URL(linkedURL).searchParams.get("item")!,
    );
    await views.getByRole("button", { name: "Открыть источник", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Источник F027 " + stamp, exact: true })).toBeVisible();
    await expect(bases.getByLabel("Выбрать реестр")).toHaveValue(databaseId);
    await expect(page).toHaveURL(new RegExp("item=" + databaseId));
    await page.goBack();
    await expect(page).toHaveURL(linkedURL);
    await expect(views.getByRole("button", { name: "Идея Б", exact: true })).toBeVisible();
    await page.goForward();
    await expect(bases.getByLabel("Выбрать реестр")).toHaveValue(databaseId);
    await page.getByRole("button", { name: "Представления", exact: true }).click();
    await page.getByLabel("Выбрать представление").selectOption({ label: "Избранные идеи" });
    await expect(views.getByRole("button", { name: "Идея А", exact: true })).toHaveCount(0);
    await expect(views.getByRole("button", { name: "Изменить Оценка: Идея Б", exact: true })).toHaveText(
      "25",
    );
    await page.getByLabel("Выбрать представление").selectOption({ label: "Все идеи" });
    await expect(views.getByRole("button", { name: "Идея А", exact: true })).toBeVisible();
  } finally {
    if (pages.length) {
      const ids = (
        await db.query(
          "SELECT id FROM pages WHERE (id=ANY($1::uuid[]) OR parent_id=ANY($1::uuid[])) AND owner_id=$2",
          [pages, FIXTURES.alice],
        )
      ).rows.map((r) => r.id);
      await db.query("DELETE FROM document_updates WHERE document_id=ANY($1::uuid[])", [ids]);
      await db.query("DELETE FROM document_checkpoints WHERE page_id=ANY($1::uuid[])", [ids]);
      await db.query("DELETE FROM personal_items WHERE kind='page' AND target_id=ANY($1::uuid[])", [ids]);
      await db.query("DELETE FROM pages WHERE id=ANY($1::uuid[])", [ids]);
    }
  }
});
