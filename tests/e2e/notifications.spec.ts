import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema, NotificationPreferenceSchema } from "@polka/contracts";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("worker event reaches shell inbox; task navigation, preferences and mobile dialog remain usable", async ({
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
    alice = await token();
  const before = (await db.query("SELECT * FROM notification_preferences WHERE user_id=$1", [FIXTURES.bob]))
    .rows[0];
  try {
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          alice,
          "POST",
          command({
            projectId: p.projectId,
            title: "Проверить новый центр уведомлений",
            assigneeIds: [FIXTURES.bob],
          }),
        )
      ).json(),
    );
    await page.goto("/");

    await signIn(page, "bob");
    await page.getByRole("button", { name: /^Уведомления/ }).click();
    const dialog = page.getByRole("dialog", { name: "Уведомления" });
    const item = dialog.getByRole("button", { name: "Открыть задачу " + task.title });
    await expect(item).toBeVisible({ timeout: 25000 });
    await item.click();
    await expect(page.getByRole("dialog", { name: "Задача" })).toBeVisible();
    const mute = page.getByRole("button", { name: "Отключить уведомления задачи", exact: true });
    const unmute = page.getByRole("button", { name: "Включить уведомления задачи", exact: true });
    await expect(mute).toBeEnabled();
    await mute.press("Enter");
    await expect(unmute).toBeEnabled();
    await page.reload();
    await unmute.click();
    await expect(mute).toBeEnabled();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: /^Уведомления/ }).click();
    await dialog.getByRole("button", { name: "Настройки", exact: true }).click();
    await expect(dialog.getByLabel("Часовой пояс уведомлений")).toBeVisible();
    const bob = await token("bob");
    const { version, ...preference } = NotificationPreferenceSchema.parse(
      await (await request("/api/v1/me/notifications/preferences", bob)).json(),
    );
    expect(
      (
        await request(
          "/api/v1/me/notifications/preferences",
          bob,
          "POST",
          command({ ...preference, timezone: "Europe/Moscow" }, version),
        )
      ).status,
    ).toBe(200);
    await dialog.getByLabel("Часовой пояс уведомлений").fill("Asia/Bangkok");
    await dialog.getByRole("button", { name: "Сохранить настройки", exact: true }).click();
    await dialog.getByRole("button", { name: "Загрузить актуальные настройки", exact: true }).click();
    await expect(dialog.getByLabel("Часовой пояс уведомлений")).toHaveValue("Europe/Moscow");
    await dialog.getByLabel("Часовой пояс уведомлений").fill("Asia/Bangkok");
    await dialog.getByRole("button", { name: "Сохранить настройки", exact: true }).click();
    await expect(dialog.getByText("Настройки сохранены")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    const bounds = await dialog.boundingBox();
    expect(bounds?.width).toBeLessThanOrEqual(390);
    await expect(dialog.getByRole("button", { name: "Сохранить настройки", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Сохранить настройки", exact: true }).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole("button", { name: "Сохранить настройки", exact: true })).toBeInViewport();
    await page.screenshot({ path: ".local/evidence/F021-notifications-mobile.png", fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await dialog.getByRole("button", { name: /^Входящие/ }).click();
    await page.screenshot({ path: ".local/evidence/F021-notifications-desktop.png", fullPage: true });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  } finally {
    await db.query("DELETE FROM notification_preferences WHERE user_id=$1", [FIXTURES.bob]);
    if (before)
      await db.query(
        "INSERT INTO notification_preferences(user_id,timezone,channels,version,updated_at) VALUES($1,$2,$3,$4,$5)",
        [before.user_id, before.timezone, before.channels, before.version, before.updated_at],
      );
    await dropScratchProject(p.projectId, db);
  }
});
