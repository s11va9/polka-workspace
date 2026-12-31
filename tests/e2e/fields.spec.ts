import { openProjectTools } from "../project-tools.js";
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { TaskCardSchema, FieldDefinitionSchema, z } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, FIXTURES, command } from "../helpers.js";
import { signIn } from "../sign-in.js";
// Its own pool: browser test files share one worker, and mfa-setup ends the shared one in its afterAll.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => pool.end());
test("fields are defined in settings, filled in the card, shown as stickers and survive an archived option", async ({
  page,
}, testInfo) => {
  const p = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    pool,
  );
  const jwt = await token();
  const title = "F011 UI " + randomUUID();
  const task = TaskCardSchema.parse(
    await (await request("/api/v1/tasks", jwt, "POST", command({ projectId: p.projectId, title }))).json(),
  );
  try {
    await page.goto(`/?task=${task.key}`);

    await signIn(page, "alice");
    const panel = page.getByTestId("task-card-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("region", { name: "Поля задачи" })).toContainText(
      "кнопкой «Поля и стикеры»",
    );
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    // Define a sticker field; the first attempt loses its reply and the retry keeps the command ID.
    await openProjectTools(page, "Поля и стикеры");
    const settings = page.getByRole("dialog", { name: "Поля и стикеры" });
    await expect(settings).toBeVisible();
    const ids: string[] = [];
    let fail = true;
    await page.route(`**/api/v1/projects/${p.projectId}/fields`, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      ids.push((route.request().postDataJSON() as { commandId: string }).commandId);
      if (fail) {
        fail = false;
        return route.abort();
      }
      return route.continue();
    });
    const form = settings.getByRole("form", { name: "Новое поле" });
    await form.getByLabel("Название").fill("Этап");
    await form.getByLabel("Тип").selectOption("select");
    await form.getByLabel("Варианты, по одному в строке").fill("Анализ\nСборка");
    await form.getByRole("button", { name: "Добавить поле" }).click();
    await expect(form.getByRole("alert")).toBeVisible();
    await expect(form.getByLabel("Название")).toHaveValue("Этап");
    await form.getByRole("button", { name: "Добавить поле" }).click();
    await expect(settings.getByRole("textbox", { name: "Название поля Этап" })).toBeVisible();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    await page.unroute(`**/api/v1/projects/${p.projectId}/fields`);
    await form.getByLabel("Название").fill("Бюджет");
    await form.getByLabel("Тип").selectOption("number");
    await form.getByLabel("Показывать на карточке").uncheck();
    await form.getByRole("button", { name: "Добавить поле" }).click();
    await expect(settings.getByRole("textbox", { name: "Название поля Бюджет" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    // Fill both in the card and save them with the card.
    const row = page
      .getByTestId("task-row")
      .filter({ has: page.getByRole("button", { name: `Открыть задачу: ${title}`, exact: true }) });
    await row.getByRole("button", { name: `Открыть задачу: ${title}`, exact: true }).click();
    const fields = panel.getByRole("region", { name: "Поля задачи" });
    await fields.getByLabel("Этап").selectOption({ label: "Сборка" });
    await fields.getByLabel("Бюджет").fill("1500");
    await expect(panel.getByText("Изменения сохранены")).toBeVisible();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    const stickers = row.getByRole("list", { name: `Стикеры задачи ${title}` });
    await expect(stickers).toContainText("Этап: Сборка");
    await expect(stickers).not.toContainText("Бюджет");
    // Archive the chosen option: the value stays on the task and on the board.
    await openProjectTools(page, "Поля и стикеры");
    const stage = settings
      .getByRole("listitem")
      .filter({ has: page.getByRole("textbox", { name: "Название поля Этап" }) });
    await stage
      .getByRole("listitem")
      .filter({ has: page.getByRole("textbox", { name: "Вариант Сборка" }) })
      .getByRole("button", { name: "В архив" })
      .click();
    await stage.getByRole("button", { name: "Сохранить поле" }).click();
    await expect(settings.getByRole("alert")).toHaveCount(0);
    await expect(
      stage
        .getByRole("listitem")
        .filter({ has: page.getByRole("textbox", { name: "Вариант Сборка" }) })
        .getByRole("button", { name: "Вернуть" }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await settings.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("fields-settings-mobile.png"),
      animations: "disabled",
    });
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(stickers).toContainText("Этап: Сборка (вариант в архиве)");
    await row.getByRole("button", { name: `Открыть задачу: ${title}`, exact: true }).click();
    await expect(fields.getByLabel("Этап")).toHaveValue(
      (await fieldsOf(jwt, p.projectId)).find((f) => f.name === "Этап")!.options[1]!.id,
    );
    await page.screenshot({ path: testInfo.outputPath("fields-board-desktop.png"), animations: "disabled" });
    await fields.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await fields.screenshot({ path: testInfo.outputPath("fields-card-section.png"), animations: "disabled" });
    const saved = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${task.id}`, jwt)).json());
    expect(saved.fields?.map((v) => v.value)).toEqual([expect.any(String), 1500]);
  } finally {
    await dropScratchProject(p.projectId, pool);
  }
});
async function fieldsOf(jwt: string, projectId: string) {
  return z
    .array(FieldDefinitionSchema)
    .parse(await (await request(`/api/v1/projects/${projectId}/fields`, jwt)).json());
}
