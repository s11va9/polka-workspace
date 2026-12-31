import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { TaskCardSchema } from "@polka/contracts";
import { scratchProject, dropScratchProject, request, token, FIXTURES, command } from "../helpers.js";
import { signIn } from "../sign-in.js";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => pool.end());
for (const mobile of [false, true])
  test(`global body search opens a task outside the current project (${mobile ? "touch/dark" : "desktop/keyboard"})`, async ({
    page,
  }) => {
    const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool),
      jwt = await token(),
      q = "cross" + randomUUID().slice(0, 8),
      title = "Проверить общий поиск " + q;
    try {
      const created = await request(
        "/api/v1/tasks",
        jwt,
        "POST",
        command({
          projectId: f.projectId,
          title,
          description: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: `Текст ${q} <b>без HTML</b>` }] }],
          },
        }),
      );
      expect(created.status).toBe(201);
      const task = TaskCardSchema.parse(await created.json());
      const doc = await request(
        "/api/v1/pages",
        jwt,
        "POST",
        command({
          projectId: f.projectId,
          parentId: null,
          title: "Документ " + q,
          icon: "page",
          cover: "none",
        }),
      );
      expect(doc.status).toBe(201);
      if (mobile) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.addInitScript(() => localStorage.setItem("polka.theme", "dark"));
      }
      await page.goto("/");

      await signIn(page, "alice");
      await expect(page.getByTestId("working-shell")).toBeVisible();
      await page.keyboard.press("Control+k");
      const input = page.getByRole("combobox", { name: "Поиск по полке" });
      await input.fill(q);
      const palette = page.locator(".polka-search");
      await expect(palette.getByRole("option")).toHaveCount(2);
      await expect(palette.getByText("Найдено: 2", { exact: true })).toBeVisible();
      await expect(palette.locator(".polka-search-snippet")).toContainText("<b>без HTML</b>");
      await expect(palette.locator(".polka-search-snippet b")).toHaveCount(0);
      expect(await palette.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      await page.screenshot({
        path: `.local/evidence/F036-${mobile ? "mobile-dark" : "desktop"}.png`,
        fullPage: true,
      });
      await palette.getByRole("button", { name: "Документы", exact: true }).click();
      await expect(palette.getByRole("option")).toHaveCount(1);
      await expect(palette.getByText("Документ " + q, { exact: true })).toBeVisible();
      await palette.getByRole("option").click();
      await expect(page).toHaveURL(/page=/);
      await expect(page.getByRole("heading", { name: "Документ " + q, exact: true })).toBeVisible();
      await page.keyboard.press("Control+k");
      await input.fill(task.key);
      await expect(palette.getByRole("option")).toHaveCount(1);
      if (mobile) await palette.getByRole("option").click();
      else {
        await input.press("ArrowDown");
        await input.press("Enter");
      }
      await expect(page.getByTestId("task-card-panel")).toBeVisible();
      await expect(page).toHaveURL(new RegExp("task=" + task.key));
      await expect(page.getByLabel("Название задачи", { exact: true })).toHaveValue(title);
    } finally {
      await page.close();
      await dropScratchProject(f.projectId, pool);
    }
  });
