import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { TaskCardSchema, ChatPageSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("task discussion keeps draft, escaped content, mentions, thread, reactions and read marker after reload", async ({
  page,
}) => {
  const p = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
      ],
      undefined,
      db,
    ),
    alice = await token(),
    bob = await token("bob");
  try {
    await db.query("UPDATE projects SET name='Продукт' WHERE id=$1", [p.projectId]);
    const t = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          alice,
          "POST",
          command({ projectId: p.projectId, title: "Дизайн главной страницы" }),
        )
      ).json(),
    );
    await request(
      `/api/v1/tasks/${t.id}/chat`,
      bob,
      "POST",
      command({
        action: "send",
        clientMessageId: randomUUID(),
        text: 'Готово <img src=x onerror="window.pwned=1">',
        mentions: [FIXTURES.alice],
        replyTo: null,
      }),
    );
    await page.goto("/?task=" + t.key);

    await signIn(page, "alice");
    const panel = page.getByTestId("task-card-panel");
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: "Обсуждение", exact: true }).click();
    const chat = panel.getByRole("region", { name: "Обсуждение задачи" });
    await expect(chat).toContainText('Готово <img src=x onerror="window.pwned=1">');
    expect(await page.evaluate(() => "pwned" in window)).toBe(false);
    const seed = ChatPageSchema.parse(await (await request(`/api/v1/tasks/${t.id}/chat`, bob)).json())
      .messages[0]!;
    await request(
      `/api/v1/tasks/${t.id}/chat`,
      bob,
      "POST",
      command(
        { action: "edit", messageId: seed.id, text: "Дизайн готов к обсуждению", mentions: [FIXTURES.alice] },
        seed.version,
      ),
    );
    await expect(chat).toContainText("Дизайн готов к обсуждению");

    await expect(chat).toContainText("1 непрочитанных");
    await chat.getByRole("textbox", { name: "Сообщение команде" }).fill("Черновик команды");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: "Открыть задачу: Дизайн главной страницы", exact: true }).click();
    await panel.getByRole("button", { name: "Обсуждение", exact: true }).click();
    await expect(chat.getByRole("textbox", { name: "Сообщение команде" })).toHaveValue("Черновик команды");
    await chat.getByRole("combobox", { name: "Упомянуть участника" }).selectOption(FIXTURES.bob);
    const endpoint = `**/api/v1/tasks/${t.id}/chat`;
    await page.route(endpoint, async (route) => {
      if (route.request().method() === "POST" && route.request().postDataJSON()?.payload?.action === "send") {
        await route.fetch();
        await route.abort("failed");
        await page.unroute(endpoint);
      } else await route.continue();
    });
    await chat.getByRole("button", { name: "Отправить", exact: true }).click();
    await expect(chat.getByRole("button", { name: "Повторить действие", exact: true })).toBeVisible();
    await chat.getByRole("button", { name: "Повторить действие", exact: true }).click();

    await expect(chat.locator(".chat-message").filter({ hasText: "Черновик команды" })).toBeVisible();
    await expect(chat.getByRole("textbox", { name: "Сообщение команде" })).toHaveValue("");
    const composer = chat.getByRole("textbox", { name: "Сообщение команде" });
    await composer.fill("Общий черновик");
    await chat.getByRole("button", { name: "Изменить сообщение 2", exact: true }).click();
    await composer.fill("Черновик изменения");
    await chat.getByRole("button", { name: "Отмена", exact: true }).click();
    await expect(composer).toHaveValue("Общий черновик");
    await chat.getByRole("button", { name: "Ответить на сообщение Борис", exact: true }).click();
    await expect(composer).toHaveValue("");
    await composer.fill("Черновик Борису");
    await chat.getByRole("button", { name: "Обсуждение", exact: true }).click();
    await expect(composer).toHaveValue("Общий черновик");
    await chat.getByRole("button", { name: "Ответить на сообщение Алиса", exact: true }).click();
    await expect(composer).toHaveValue("");
    await expect(chat).toContainText("Ответ · Алиса · №2");
    await chat.getByRole("button", { name: "Обсуждение", exact: true }).click();
    await chat.getByRole("button", { name: "Ответить на сообщение Борис", exact: true }).click();
    await expect(composer).toHaveValue("Черновик Борису");
    await chat.getByRole("textbox", { name: "Сообщение команде" }).fill("Ответ в треде");
    await chat.getByRole("button", { name: "Отправить", exact: true }).click();
    await expect(chat.locator(".chat-message").filter({ hasText: "Ответ в треде" })).toBeVisible();
    const reply = chat.locator(".chat-message").filter({ hasText: "Ответ в треде" });
    await reply.getByLabel("Добавить реакцию к сообщению 3", { exact: true }).click();
    await reply.getByRole("button", { name: "Добавить реакцию 👍", exact: true }).click();
    await expect(reply.getByRole("button", { name: "Реакция 👍: 1", exact: true })).toBeVisible();
    await reply.getByRole("button", { name: "Изменить сообщение 3", exact: true }).click();
    await chat.getByRole("textbox", { name: "Сообщение команде" }).fill("Согласованный ответ");
    await chat.getByRole("button", { name: "Сохранить", exact: true }).click();
    await expect(chat.locator(".chat-message").filter({ hasText: "Согласованный ответ" })).toBeVisible();
    await chat.getByRole("button", { name: "Всё прочитано", exact: true }).click();
    await expect(chat.getByRole("button", { name: "Всё прочитано", exact: true })).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: ".local/evidence/S04-chat-desktop.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: ".local/evidence/S04-chat-mobile.png", fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.reload();
    await panel.getByRole("button", { name: "Обсуждение", exact: true }).click();
    await chat.getByRole("button", { name: "Ответы (1)", exact: true }).click();
    await expect(chat).toContainText("Согласованный ответ");
    const data = ChatPageSchema.parse(await (await request(`/api/v1/tasks/${t.id}/chat`, alice)).json());
    expect(data.lastSequence).toBe(3);
    expect(data.readSequence).toBe(3);
    expect(data.messages.find((m) => m.sequence === 2)!.mentions.map((m) => m.id)).toEqual([FIXTURES.bob]);
    await chat
      .locator(".chat-message")
      .filter({ hasText: "Согласованный ответ" })
      .getByRole("link", { name: "Профиль: Алиса", exact: true })
      .click();
    const profile = page.getByRole("article", { name: "Сведения о пользователе" });
    await expect(profile.getByRole("heading", { name: "Алиса", exact: true })).toBeVisible();
    await expect(profile.getByRole("textbox")).toHaveCount(0);
  } finally {
    await dropScratchProject(p.projectId, db);
  }
});
