import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
test("selection comments preserve exact lost-response retry, replies/edits/resolve and explicit orphan with accessible mobile dialog", async ({
  page,
}) => {
  let id: string | null = null;
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    const create = page.getByRole("dialog", { name: "Новая страница" });
    const title = "Обсуждения " + Date.now();
    await create.getByLabel("Название страницы").fill(title);
    await create.getByRole("button", { name: "Создать страницу", exact: true }).click();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(page).toHaveURL(/[?&]page=[0-9a-f-]{36}(?:&|$)/i);
    id = new URL(page.url()).searchParams.get("page");
    if (!id) throw new Error("Missing page ID");
    const text = page.getByRole("textbox", { name: "Содержимое документа" });
    await expect(text).toBeVisible();
    await text.fill("prefix решение suffix");
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    await text.press("Home");
    for (let i = 0; i < 7; i++) await text.press("ArrowRight");
    for (let i = 0; i < 7; i++) await text.press("Shift+ArrowRight");
    await page.getByRole("button", { name: "Комментировать выделение", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Комментарии страницы" }),
      body = "<script>alert(1)</script> Обсудим решение";
    await expect(dialog.locator("blockquote")).toHaveText("решение");
    await dialog.getByLabel("Новый комментарий", { exact: true }).fill(body);
    const creates: string[] = [];
    let acceptedStatus: number | undefined;
    await page.route("**/comments/commands", async (route) => {
      const payload = route.request().postData()!;
      if (JSON.parse(payload).payload.action !== "create") return route.continue();
      creates.push(payload);
      if (creates.length > 1) return route.continue();
      const response = await route.fetch();
      acceptedStatus = response.status();
      await route.abort("failed");
    });
    await Promise.all([
      page.waitForEvent("requestfailed", {
        predicate: (request) =>
          request.method() === "POST" &&
          new URL(request.url()).pathname === `/api/v1/pages/${id}/comments/commands`,
      }),
      dialog.getByRole("button", { name: "Отправить", exact: true }).click(),
    ]);
    expect(acceptedStatus).toBe(201);
    expect(creates).toHaveLength(1);
    const retry = dialog.getByRole("button", { name: "Повторить запрос", exact: true });
    await expect(retry).toBeVisible();
    await expect(retry).toBeEnabled();
    expect(
      (await db.query("SELECT count(*)::int AS n FROM document_comment_threads WHERE page_id=$1", [id]))
        .rows[0].n,
    ).toBe(1);
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole("button", { name: "Комментарии", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Комментарии", exact: true }).click();
    await retry.click();
    const messages = dialog.getByLabel("Сообщения обсуждения", { exact: true });
    await expect(messages).toContainText(body);
    expect(creates).toHaveLength(2);
    expect(creates[1]).toBe(creates[0]);
    expect(await messages.locator("script").count()).toBe(0);
    expect(
      (await db.query("SELECT count(*)::int AS n FROM document_comment_threads WHERE page_id=$1", [id]))
        .rows[0].n,
    ).toBe(1);
    await dialog.getByLabel("Ответ в обсуждение", { exact: true }).fill("Первый ответ");
    await dialog.getByRole("button", { name: "Отправить", exact: true }).click();
    await expect(messages).toContainText("Первый ответ");
    await messages.getByRole("button", { name: "Изменить сообщение", exact: true }).last().click();
    await dialog.getByLabel("Изменить комментарий", { exact: true }).fill("Уточнённый ответ");
    await dialog.getByRole("button", { name: "Отправить", exact: true }).click();
    await expect(messages).toContainText("Уточнённый ответ");
    await dialog.getByRole("button", { name: "Отметить решённым", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Открыть снова", exact: true })).toBeVisible();
    await expect(dialog.getByLabel("Ответ в обсуждение", { exact: true })).not.toBeVisible();
    await dialog.getByRole("button", { name: "Открыть снова", exact: true }).click();
    await expect(dialog.getByLabel("Ответ в обсуждение", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Показать фрагмент", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await text.fill("Фрагмент заменён");
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
    await page.getByRole("button", { name: "Комментарии", exact: true }).click();
    await expect(
      dialog.getByText("Фрагмент удалён или перестроен. Обсуждение сохранено без привязки.", { exact: true }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(async () => {
      const b = await dialog.boundingBox();
      expect(b?.x).toBeGreaterThanOrEqual(0);
      expect((b?.x ?? 0) + (b?.width ?? 0)).toBeLessThanOrEqual(390);
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }).toPass({ timeout: 2000 });
    await page.screenshot({ path: ".local/evidence/F024-comments-mobile.png", fullPage: true });
    await messages.getByRole("button", { name: "Удалить сообщение", exact: true }).last().click();
    await dialog.getByRole("button", { name: "Подтвердить удаление", exact: true }).click();
    await expect(messages.getByText("Сообщение удалено", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Удалить обсуждение", exact: true }).click();
    await dialog.getByRole("button", { name: "Подтвердить удаление", exact: true }).click();
    await expect(dialog.getByText("Обсуждений пока нет.", { exact: true })).toBeVisible();
  } finally {
    await page.goto("about:blank").catch(() => {});
    if (id) {
      await db.query(
        "DELETE FROM document_comment_messages WHERE thread_id IN (SELECT id FROM document_comment_threads WHERE page_id=$1)",
        [id],
      );
      await db.query("DELETE FROM document_comment_threads WHERE page_id=$1", [id]);
      await db.query("DELETE FROM personal_items WHERE target_id=$1", [id]);
      await db.query("DELETE FROM document_updates WHERE document_id=$1", [id]);
      await db.query("DELETE FROM pages WHERE id=$1", [id]);
    }
  }
});
