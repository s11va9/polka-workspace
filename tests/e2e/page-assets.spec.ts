import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
test("personal page scans and inserts a real image with a private blob preview and reloads it", async ({
  page,
}) => {
  let id: string | null = null;
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Новая страница" });
    await dialog.getByLabel("Название страницы").fill("Иллюстрация " + Date.now());
    await dialog.getByRole("button", { name: "Создать страницу", exact: true }).click();
    const text = page.getByRole("textbox", { name: "Содержимое документа" });
    await expect(text).toBeVisible();
    id = new URL(page.url()).searchParams.get("page");
    await page.getByText("Файлы страницы", { exact: true }).click();
    await page.getByLabel("Файл для страницы").setInputFiles({
      name: "pixel.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL1sAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await expect(page.getByRole("button", { name: "Вставить изображение", exact: true })).toBeVisible({
      timeout: 25000,
    });
    await page.getByRole("button", { name: "Вставить изображение", exact: true }).click();
    const image = text.getByRole("img", { name: "pixel.png" });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(1);
    expect(await image.getAttribute("src")).toMatch(/^blob:/);
    await expect(
      page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
    ).toHaveText("Сохранено");
    await page.reload();
    await expect(page.locator(".save-status")).toHaveText("Сохранено", { timeout: 15000 });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(1);
    expect(await image.getAttribute("src")).toMatch(/^blob:/);
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    await page.screenshot({ path: ".local/evidence/F023-page-assets.png", fullPage: true });
  } finally {
    await page.goto("about:blank");
    if (id) {
      // Worker/file API exercise is real; remove synthetic blobs through the same private storage adapter.
      await db.query(
        "UPDATE uploads SET state='deleting',lease_token=NULL,lease_until=NULL,retry_at=NULL WHERE page_id=$1",
        [id],
      );
      await db.query("SELECT pg_notify($1,'')", ["polka_file_jobs"]);
      await expect
        .poll(
          async () =>
            Number(
              (
                await db.query(
                  "SELECT count(*)::int AS n FROM uploads WHERE page_id=$1 AND state!='deleted'",
                  [id],
                )
              ).rows[0].n,
            ),
          { timeout: 20000 },
        )
        .toBe(0);
      await db.query(
        "DELETE FROM upload_operations WHERE upload_id IN (SELECT id FROM uploads WHERE page_id=$1)",
        [id],
      );
      await db.query("DELETE FROM uploads WHERE page_id=$1", [id]);
      await db.query("DELETE FROM personal_items WHERE target_id=$1", [id]);
      await db.query("DELETE FROM document_updates WHERE document_id=$1", [id]);
      await db.query("DELETE FROM pages WHERE id=$1", [id]);
    }
  }
});
