import { usePageAction } from "./page-tools.js";
import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
test("file template resumes exact lost start/publication replies, creates new upload and stays usable on mobile", async ({
  page,
}) => {
  test.setTimeout(150000);
  const stamp = Date.now(),
    source = "Материалы " + stamp,
    target = "Копия материалов " + stamp,
    name = "Шаблон с файлом " + stamp;
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    const create = page.getByRole("dialog", { name: "Новая страница" });
    await create.getByLabel("Название страницы").fill(source);
    await create.getByRole("button", { name: "Создать страницу", exact: true }).click();
    const text = page.getByRole("textbox", { name: "Содержимое документа" });
    await expect(text).toBeVisible();
    await text.fill("Материалы проекта");
    await page.getByText("Файлы страницы", { exact: true }).click();
    const region = page.getByRole("region", { name: "Вложения" }),
      bytes = Buffer.from("Общие материалы шаблона\n");
    await region
      .getByLabel("Файл для страницы")
      .setInputFiles({ name: "template-notes.txt", mimeType: "text/plain", buffer: bytes });
    await expect(region.getByRole("button", { name: "Вставить файл", exact: true })).toBeVisible({
      timeout: 55000,
    });
    await region.getByRole("button", { name: "Вставить файл", exact: true }).click();
    await expect(text).toContainText("template-notes.txt");
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    await usePageAction(page, "Шаблон");
    const save = page.getByRole("dialog", { name: "Сохранить шаблон" });
    await save.getByLabel("Название шаблона").fill(name);
    await save.getByRole("button", { name: "Сохранить шаблон", exact: true }).click();
    await expect(save).not.toBeVisible();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    await create.getByLabel("Название страницы").fill(target);
    const option = create.getByLabel("Шаблон страницы").locator("option").filter({ hasText: name });
    await expect(option).toContainText("вложений: 1");
    await create.getByLabel("Шаблон страницы").selectOption((await option.getAttribute("value")) ?? "");
    let lostStart = false,
      lostPublish = false;
    await page.route("**/pages/from-template", async (route) => {
      if (!lostStart) {
        lostStart = true;
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    });
    await page.route("**/page-template-clones/*/continue", async (route) => {
      if (!lostPublish) {
        const response = await route.fetch();
        if ((await response.json()).state === "published") {
          lostPublish = true;
          await route.abort("failed");
        } else await route.fulfill({ response });
      } else await route.continue();
    });
    await create.getByRole("button", { name: "Создать страницу", exact: true }).click();
    await expect(create.getByRole("button", { name: "Повторить создание" })).toBeVisible();
    await create.getByRole("button", { name: "Повторить создание" }).click();
    await expect(create.getByRole("button", { name: "Проверить снова" })).toBeVisible({ timeout: 55000 });
    await expect(
      create.getByText("Не удалось создать страницу. Ввод сохранён.", { exact: true }),
    ).toHaveCount(0);
    await expect(create.getByRole("status")).toHaveText("Результат операции не подтверждён.");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(async () => {
      const bounds = await create.boundingBox();
      expect(bounds?.x).toBeGreaterThanOrEqual(0);
      expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(390);
      expect(await create.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }).toPass({ timeout: 2000 });
    await page.screenshot({ path: ".local/evidence/F024-file-template-mobile.png", fullPage: true });
    await create.getByRole("button", { name: "Проверить снова" }).click();
    await expect(create).not.toBeVisible();
    await expect(text).toContainText("template-notes.txt");
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    const copyId = new URL(page.url()).searchParams.get("page")!;
    expect(
      Number((await db.query("SELECT count(*) FROM pages WHERE title=$1", [target])).rows[0].count),
    ).toBe(1);
    const records = (
      await db.query<{ id: string; page_id: string }>(
        "SELECT id,page_id FROM uploads WHERE page_id IN (SELECT id FROM pages WHERE title=ANY($1::text[]))",
        [[source, target]],
      )
    ).rows;
    expect(records).toHaveLength(2);
    expect(new Set(records.map((r) => r.id)).size).toBe(2);
    expect(records.some((r) => r.page_id === copyId)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: ".local/evidence/F024-file-template-desktop.png", fullPage: true });
  } finally {
    await page.goto("about:blank").catch(() => {});
    // Retain published manifests for worker-owned byte deletion; never orphan a live object.
    const ids = (
      await db.query<{ id: string }>("SELECT id FROM pages WHERE title=ANY($1::text[])", [[source, target]])
    ).rows.map((r) => r.id);
    await db.query(
      "UPDATE uploads SET state='deleting',lease_token=NULL,lease_until=NULL,retry_at=NULL WHERE page_id=ANY($1::uuid[]) AND state NOT IN ('deleted','aborted')",
      [ids],
    );
    // A fixture SQL update bypasses the API's commit-time wake hint; emit the same public channel.
    await db.query("SELECT pg_notify('polka_file_jobs',$1)", [ids[0] ?? "fixture-cleanup"]);
    await expect
      .poll(
        async () =>
          Number(
            (
              await db.query(
                "SELECT count(*) FROM uploads WHERE page_id=ANY($1::uuid[]) AND state NOT IN ('deleted','aborted')",
                [ids],
              )
            ).rows[0].count,
          ),
        { timeout: 65000 },
      )
      .toBe(0);
    const clones = (
      await db.query<{ id: string }>(
        "SELECT id FROM file_clone_batches WHERE source_page_id=ANY($1::uuid[]) OR page_id=ANY($1::uuid[])",
        [ids],
      )
    ).rows.map((r) => r.id);
    await db.query("DELETE FROM document_template_clone_intents WHERE id=ANY($1::uuid[])", [clones]);
    await db.query(
      "DELETE FROM file_clone_attempts WHERE item_id IN (SELECT id FROM file_clone_items WHERE batch_id=ANY($1::uuid[]))",
      [clones],
    );
    await db.query("DELETE FROM file_clone_items WHERE batch_id=ANY($1::uuid[])", [clones]);
    await db.query("DELETE FROM file_clone_batches WHERE id=ANY($1::uuid[])", [clones]);
    await db.query(
      "DELETE FROM upload_operations WHERE upload_id IN (SELECT id FROM uploads WHERE page_id=ANY($1::uuid[]))",
      [ids],
    );
    await db.query("DELETE FROM uploads WHERE page_id=ANY($1::uuid[])", [ids]);
    await db.query("DELETE FROM document_templates WHERE page_id=ANY($1::uuid[])", [ids]);
    await db.query("DELETE FROM personal_items WHERE target_id=ANY($1::uuid[])", [ids]);
    await db.query("DELETE FROM document_updates WHERE document_id=ANY($1::uuid[])", [ids]);
    await db.query("DELETE FROM pages WHERE id=ANY($1::uuid[])", [ids]);
  }
});
