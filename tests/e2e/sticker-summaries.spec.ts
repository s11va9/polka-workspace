import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema, FieldDefinitionSchema } from "@polka/contracts";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("compact numeric column sum follows current sprint at desktop and mobile; filter can be cleared", async ({
  page,
}) => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    await db.query("UPDATE projects SET name='ПОЛКА — итерация' WHERE id=$1", [f.projectId]);
    const dates = (
      await db.query<{ today: string; future: string }>(
        "SELECT CURRENT_DATE::text today,(CURRENT_DATE+7)::text future",
      )
    ).rows[0]!;
    const field = async (payload: object) => {
      const r = await request(`/api/v1/projects/${f.projectId}/fields`, jwt, "POST", command(payload));
      expect(r.status).toBe(201);
      return FieldDefinitionSchema.parse(await r.json());
    };
    const n = await field({ name: "Очки", type: "number", showOnCard: true }),
      s = await field({
        name: "Спринт",
        type: "sprint",
        showOnCard: true,
        options: [
          { label: "Сейчас", color: "blue", startDate: dates.today, endDate: dates.today },
          { label: "Позже", color: "gray", startDate: dates.future, endDate: dates.future },
        ],
      });
    const tasks = [];
    for (const [index, title] of ["Сейчас — верстка", "Сейчас — API", "Будущий — аналитика"].entries()) {
      const r = await request("/api/v1/tasks", jwt, "POST", command({ projectId: f.projectId, title }));
      expect(r.status).toBe(201);
      const t = TaskCardSchema.parse(await r.json());
      const saved = await request(
        `/api/v1/tasks/${t.id}`,
        jwt,
        "PATCH",
        command(
          { fields: { [n.id]: [2, 3, 7][index], [s.id]: s.options[index < 2 ? 0 : 1]!.id } },
          t.version,
        ),
      );
      expect(saved.status).toBe(200);
      tasks.push(TaskCardSchema.parse(await saved.json()));
    }
    await page.goto("/?task=" + tasks[0]!.key);

    await signIn(page, "alice");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    const totals = page.getByLabel("Суммы числовых стикеров").first();
    await expect(totals).toHaveText("Σ Очки: 12");
    await expect(page.locator(".shell-task-card").filter({ hasText: "Будущий — аналитика" })).toHaveCount(1);
    const controls = page.getByRole("group", { name: "Фильтры и поиск задач" });
    await expect(page.getByRole("button", { name: "Фильтры", exact: true })).toHaveCount(0);
    const fields = controls.getByRole("button", { name: "Поля", exact: true });
    await expect(fields).toHaveAttribute("aria-expanded", "false");
    await fields.click();
    await controls.getByLabel("Фильтр Спринт").selectOption("__current__");
    await fields.click();
    await expect(fields).toHaveAttribute("aria-expanded", "false");
    await expect(controls.getByLabel("Фильтр Спринт")).toHaveValue("__current__");
    await expect(controls.getByLabel("Фильтр Очки")).toBeHidden();
    await expect(page.locator(".shell-task-card").filter({ hasText: "Будущий — аналитика" })).toHaveCount(0);
    await expect(totals).toHaveText("Σ Очки: 5");
    await page.screenshot({ path: ".local/evidence/sticker-summaries-desktop.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: ".local/evidence/sticker-summaries-mobile.png" });
    await expect(controls.getByRole("textbox", { name: "Поиск задач проекта" })).toBeVisible();
    await expect(controls.getByLabel("Фильтр по статусу")).toBeVisible();
    await fields.click();
    await controls.getByLabel("Фильтр Спринт").selectOption("");
    await expect(totals).toHaveText("Σ Очки: 12");
  } finally {
    await dropScratchProject(f.projectId, db);
  }
});
