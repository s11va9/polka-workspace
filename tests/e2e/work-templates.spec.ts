import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("save a real task subtree, preview immutable template, clone through UI and keep mobile within viewport", async ({
  page,
}) => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    const root = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: f.projectId, title: "Запуск интерфейса", dueDate: "2026-10-11" }),
        )
      ).json(),
    );
    await request(
      "/api/v1/tasks",
      jwt,
      "POST",
      command({ projectId: f.projectId, title: "Проверить запуск", parentId: root.id }),
    );
    await page.goto("/?task=" + root.key);

    await signIn(page, "alice");
    await page.getByText("Настройки и история", { exact: true }).click();
    await page.getByRole("button", { name: "Сохранить задачу как шаблон" }).click();
    const save = page.getByRole("dialog", { name: "Сохранить шаблон задачи" });
    await save.getByLabel("Имя шаблона").fill("Шаблон запуска интерфейса");
    await save.getByRole("button", { name: "Сохранить шаблон", exact: true }).click();
    await expect(save).toHaveCount(0);
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: "Шаблоны", exact: true }).click();
    const panel = page.getByLabel("Шаблоны работ");
    await expect(panel).toContainText("Шаблон запуска интерфейса");
    await panel.getByRole("button", { name: "Состав и применение" }).click();
    const preview = page.getByRole("dialog", { name: "Шаблон запуска интерфейса" });
    await expect(preview).toContainText("2 задач");
    await preview.getByText("Что не переносится", { exact: true }).click();
    await expect(preview).toContainText("Приватные вложения и страницы документов");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: ".local/evidence/F032-template-preview.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await page.screenshot({ path: ".local/evidence/F032-template-mobile.png", fullPage: true });
    await preview.getByLabel(`Целевая доска в проекте`).selectOption({ label: "Основная" });
    await preview.getByLabel("Сдвиг всех дат, дней").fill("2");
    await preview.getByRole("button", { name: "Создать из шаблона", exact: true }).click();
    await expect(preview).toHaveCount(0);
    const taskDialog = page.getByRole("dialog", { name: "Задача", exact: true });
    await expect(taskDialog).toContainText("Запуск интерфейса");
    await expect
      .poll(async () =>
        Number(
          (await db.query("SELECT count(*)::int AS n FROM tasks WHERE project_id=$1", [f.projectId])).rows[0]
            .n,
        ),
      )
      .toBe(4);
    const copies = (
      await db.query(
        "SELECT id,due_date::text AS day FROM tasks WHERE project_id=$1 AND title='Запуск интерфейса' AND id<>$2",
        [f.projectId, root.id],
      )
    ).rows;
    expect(copies).toHaveLength(1);
    expect(copies[0].day).toBe("2026-10-13");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: ".local/evidence/F032-template-created.png", fullPage: true });
  } finally {
    await dropScratchProject(f.projectId, db);
  }
});
