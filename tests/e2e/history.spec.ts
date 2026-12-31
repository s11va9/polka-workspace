import { openProjectTools } from "../project-tools.js";
import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => pool.end());
test("history shows actor and before-after; archive/trash restore canonical task and child", async ({
  page,
}) => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool);
  const jwt = await token();
  let task = TaskCardSchema.parse(
    await (
      await request(
        "/api/v1/tasks",
        jwt,
        "POST",
        command({ projectId: p.projectId, title: "До F013 " + randomUUID() }),
      )
    ).json(),
  );
  const oldTitle = task.title;
  const title = "После F013 " + randomUUID();
  task = TaskCardSchema.parse(
    await (await request(`/api/v1/tasks/${task.id}`, jwt, "PATCH", command({ title }, task.version))).json(),
  );
  await request(
    "/api/v1/tasks",
    jwt,
    "POST",
    command({ projectId: p.projectId, title: "Подзадача F013", parentId: task.id }),
  );
  try {
    await page.goto(`/?task=${task.key}`);

    await signIn(page, "alice");
    const panel = page.getByTestId("task-card-panel");
    await expect(panel).toBeVisible();
    await panel.getByText("Настройки и история", { exact: true }).click();
    await panel.getByText("История изменений", { exact: true }).click();
    const history = panel.getByRole("list", { name: "Изменения задачи" });
    await expect(history).toContainText(oldTitle);
    await expect(history).toContainText(title);
    await expect(history).toContainText("Алиса");
    await panel.getByRole("button", { name: "В архив с подзадачами", exact: true }).click();
    await panel.getByRole("button", { name: "Подтвердить архивирование", exact: true }).click();
    await expect(panel).toBeHidden();
    await openProjectTools(page, "Архив и корзина");
    const recovery = page.getByRole("dialog", { name: "Архив и корзина" });
    await expect(recovery).toContainText(title);
    await expect(recovery).toContainText("Подзадача F013");
    await recovery.getByRole("button", { name: `Восстановить ${title}`, exact: true }).click();
    await expect(recovery).toContainText("Архив пуст");
    await page.keyboard.press("Escape");
    await expect(recovery).toBeHidden();
    await page.getByRole("button", { name: `Открыть задачу: ${title}`, exact: true }).click();
    await expect(panel.getByRole("textbox", { name: "Название задачи" })).toHaveValue(title);
    await panel.getByText("Настройки и история", { exact: true }).click();
    await panel.getByRole("button", { name: "В корзину с подзадачами", exact: true }).click();
    await panel.getByRole("button", { name: "Подтвердить перемещение в корзину", exact: true }).click();
    await expect(panel).toBeHidden();
    await openProjectTools(page, "Архив и корзина");
    await recovery.getByRole("button", { name: "Корзина", exact: true }).click();
    await expect(recovery).toContainText(title);
    await recovery.getByRole("button", { name: `Восстановить ${title}`, exact: true }).click();
    await expect(recovery).toContainText("Корзина пуста");
    await page.keyboard.press("Escape");
    await expect(recovery).toBeHidden();
    await page.getByRole("button", { name: `Открыть задачу: ${title}`, exact: true }).click();
    await panel.getByText("Настройки и история", { exact: true }).click();
    await panel.getByText("История изменений", { exact: true }).click();
    await expect(history).toContainText("Восстановлена задача");
    await history.scrollIntoViewIfNeeded();
    await page.screenshot({ path: ".local/evidence/F013-history-desktop.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await history.scrollIntoViewIfNeeded();
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: ".local/evidence/F013-history-mobile.png", fullPage: true });
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, pool);
  }
});
