import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { TaskCardSchema, ChatPageSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES, apiURL } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("reconnect restores current task and missed durable chat without losing draft; scoped presence reflects close", async ({
  page,
  context,
}) => {
  const p = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    db,
  );
  const alice = await token(),
    bob = await token("bob");
  let socket: WebSocket | undefined;
  const send = async (text: string) => {
    const response = await request(
      `/api/v1/tasks/${t.id}/chat`,
      bob,
      "POST",
      command({ action: "send", clientMessageId: randomUUID(), text, mentions: [], replyTo: null }),
    );
    expect(response.status).toBe(200);
  };
  const t = TaskCardSchema.parse(
    await (
      await request("/api/v1/tasks", alice, "POST", command({ projectId: p.projectId, title: "Общий план" }))
    ).json(),
  );
  try {
    await db.query("UPDATE projects SET name='Совместный проект' WHERE id=$1", [p.projectId]);
    await send("Первоначальный вариант");
    await page.goto("/?task=" + t.key);

    await signIn(page, "alice");
    const panel = page.getByTestId("task-card-panel");
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: "Обсуждение", exact: true }).click();
    const chat = panel.getByRole("region", { name: "Обсуждение задачи" });
    await expect(chat).toContainText("Первоначальный вариант");
    socket = new WebSocket(apiURL.replace(/^http/, "ws") + "/api/v1/events");
    const connected = socket;
    await new Promise<void>((resolve, reject) => {
      connected.on("open", () => connected.send(JSON.stringify({ token: bob })));
      connected.on("error", reject);
      connected.on("message", (raw) => {
        if (JSON.parse(String(raw)).type === "ready") resolve();
      });
    });
    connected.send(JSON.stringify({ type: "presence", scopeId: p.projectId }));
    await expect(page.getByTestId("project-presence")).toHaveText("2 онлайн");
    await chat.getByRole("textbox", { name: "Сообщение команде" }).fill("Сохранённый черновик");
    await context.setOffline(true);
    await expect(page.getByTestId("project-presence")).toHaveText("Нет связи");
    const seed = ChatPageSchema.parse(await (await request(`/api/v1/tasks/${t.id}/chat`, bob)).json())
      .messages[0]!;
    expect(
      (
        await request(
          `/api/v1/tasks/${t.id}/chat`,
          bob,
          "POST",
          command(
            { action: "edit", messageId: seed.id, text: "Исправленный вариант", mentions: [] },
            seed.version,
          ),
        )
      ).status,
    ).toBe(200);
    for (let i = 1; i <= 3; i++) await send("Пропущенное сообщение " + i);
    expect(
      (
        await request(
          `/api/v1/tasks/${t.id}`,
          alice,
          "PATCH",
          command({ title: "Актуальный общий план" }, t.version),
        )
      ).status,
    ).toBe(200);
    await context.setOffline(false);
    await expect(page.getByTestId("project-presence")).toHaveText("2 онлайн");
    await expect(panel.getByRole("heading", { level: 2 })).toHaveText("Актуальный общий план");
    await expect(chat).toContainText("Исправленный вариант");
    await expect(chat).not.toContainText("Первоначальный вариант");
    for (let i = 1; i <= 3; i++)
      await expect(
        chat.locator(".chat-message").filter({ hasText: "Пропущенное сообщение " + i }),
      ).toHaveCount(1);
    await expect(chat.getByRole("textbox", { name: "Сообщение команде" })).toHaveValue(
      "Сохранённый черновик",
    );
    connected.close();
    await expect(page.getByTestId("project-presence")).toHaveText("1 онлайн");
    await page.screenshot({ path: ".local/evidence/S04-realtime-desktop.png", fullPage: true });
  } finally {
    await context.setOffline(false);
    socket?.close();
    await dropScratchProject(p.projectId, db);
  }
});
