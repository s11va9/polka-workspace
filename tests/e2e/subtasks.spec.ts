import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
import { TaskCardSchema, TaskStructureSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, FIXTURES, command } from "../helpers.js";
import { signIn } from "../sign-in.js";
test.afterAll(() => pool.end());
test("checklist is identical in drawer/board, retry preserves ID and child opens its canonical card", async ({
  page,
}) => {
  const p = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    pool,
  );
  const jwt = await token();
  const title = "F010 UI " + randomUUID();
  const task = TaskCardSchema.parse(
    await (await request("/api/v1/tasks", jwt, "POST", command({ projectId: p.projectId, title }))).json(),
  );
  try {
    await page.goto(`/?task=${task.key}`);

    await signIn(page, "alice");
    const panel = page.getByTestId("task-card-panel");
    await expect(panel).toBeVisible();
    await panel.getByLabel("Новый пункт чек-листа").fill("Единый пункт");
    await panel.getByRole("button", { name: "Добавить пункт чек-листа", exact: true }).click();
    await expect(panel.getByRole("checkbox", { name: "Единый пункт", exact: true })).toBeVisible();
    await panel.getByRole("checkbox", { name: "Единый пункт", exact: true }).check();
    await expect(panel.getByRole("checkbox", { name: "Единый пункт", exact: true })).toBeChecked();
    await panel.getByLabel("Название подзадачи").fill("Канонический ребёнок");
    await panel.getByRole("button", { name: "Создать подзадачу", exact: true }).click();
    await expect(
      panel.getByRole("button", { name: "Открыть подзадачу: Канонический ребёнок", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    const row = page
      .getByTestId("task-row")
      .filter({ has: page.getByRole("button", { name: `Открыть задачу: ${title}`, exact: true }) });
    const summary = row.getByRole("button", { name: `Чек-лист ${title}: 1/1`, exact: true });
    await summary.click();
    await expect(summary).toHaveAttribute("aria-expanded", "true");
    await row.getByRole("checkbox", { name: "Единый пункт", exact: true }).uncheck();
    await expect(row.getByRole("checkbox", { name: "Единый пункт", exact: true })).not.toBeChecked();
    await row.getByRole("button", { name: `Открыть задачу: ${title}`, exact: true }).click();
    await expect(panel.getByRole("checkbox", { name: "Единый пункт", exact: true })).not.toBeChecked();
    await panel.getByLabel("Новый пункт чек-листа").fill("Черновик до закрытия");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await row.getByRole("button", { name: `Открыть задачу: ${title}`, exact: true }).click();
    await expect(panel.getByLabel("Новый пункт чек-листа")).toHaveValue("Черновик до закрытия");
    const ids: string[] = [];
    let fail = true;
    await page.route(`**/api/v1/tasks/${task.id}/checklist`, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      ids.push((route.request().postDataJSON() as { commandId: string }).commandId);
      if (fail) {
        fail = false;
        return route.abort("failed");
      }
      return route.continue();
    });
    await panel.getByRole("button", { name: "Добавить пункт чек-листа", exact: true }).click();
    await expect(
      panel.getByRole("button", { name: "Повторить сохранение чек-листа", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await row.getByRole("button", { name: `Открыть задачу: ${title}`, exact: true }).click();
    await panel.getByRole("button", { name: "Повторить сохранение чек-листа", exact: true }).click();
    await expect(panel.getByRole("checkbox", { name: "Черновик до закрытия", exact: true })).toBeVisible();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    const s = TaskStructureSchema.parse(
      await (await request(`/api/v1/tasks/${task.id}/structure`, jwt)).json(),
    );
    expect(s.checklist.map((i) => i.text)).toEqual(["Единый пункт", "Черновик до закрытия"]);
    await page.screenshot({ path: ".local/evidence/F010-desktop.png", fullPage: false });
    await panel.getByRole("button", { name: "Открыть подзадачу: Канонический ребёнок", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`task=${s.children[0]!.key}`));
    await expect(panel.getByLabel("Название задачи")).toHaveValue("Канонический ребёнок");
    await page.setViewportSize({ width: 390, height: 844 });
    const dialog = page.getByRole("dialog", { name: "Задача", exact: true });
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: ".local/evidence/F010-mobile.png", fullPage: false });
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, pool);
  }
});
