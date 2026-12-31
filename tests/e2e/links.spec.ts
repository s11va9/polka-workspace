import { openProjectTools } from "../project-tools.js";
import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, FIXTURES, command } from "../helpers.js";
import { signIn } from "../sign-in.js";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => pool.end());
test("links are added, canonical target opens, default stickers are visible and mobile stays usable", async ({
  page,
}, testInfo) => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool);
  const jwt = await token();
  const a = TaskCardSchema.parse(
    await (
      await request(
        "/api/v1/tasks",
        jwt,
        "POST",
        command({ projectId: p.projectId, title: "F012 parent " + randomUUID() }),
      )
    ).json(),
  );
  const b = TaskCardSchema.parse(
    await (
      await request(
        "/api/v1/tasks",
        jwt,
        "POST",
        command({ projectId: p.projectId, title: "F012 target " + randomUUID() }),
      )
    ).json(),
  );
  try {
    await pool.query("SELECT initialize_task_stickers($1,$2,$3)", [
      FIXTURES.organization,
      p.projectId,
      FIXTURES.alice,
    ]);
    await page.goto(`/?task=${a.key}`);

    await signIn(page, "alice");
    const panel = page.getByTestId("task-card-panel");
    await expect(panel).toBeVisible();
    const region = panel.getByRole("region", { name: "Связи задачи" });
    await region.locator("summary").click();
    await region.getByLabel("Цель связи").selectOption(b.id);
    let fail = true;
    const ids: string[] = [];
    await page.route(`**/api/v1/tasks/${a.id}/links`, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      ids.push((route.request().postDataJSON() as { commandId: string }).commandId);
      if (fail) {
        fail = false;
        return route.abort();
      }
      return route.continue();
    });
    await region.getByRole("button", { name: "Добавить связь", exact: true }).click();
    await expect(region.getByRole("alert")).toBeVisible();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: `Открыть задачу: ${a.title}`, exact: true }).click();
    await region.getByRole("button", { name: "Повторить команду связи" }).click();
    const target = region.getByRole("button", { name: `${b.key} · ${b.title}`, exact: true });
    await expect(target).toBeVisible();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    await page.unroute(`**/api/v1/tasks/${a.id}/links`);
    await target.click();
    await expect(panel.getByRole("textbox", { name: "Название задачи" })).toHaveValue(b.title);
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await openProjectTools(page, "Поля и стикеры");
    const settings = page.getByRole("dialog", { name: "Поля и стикеры" });
    await settings.getByText("Стандартные стикеры", { exact: true }).click();
    await expect(settings.getByText("Секундомер", { exact: true })).toBeVisible();
    await expect(settings.getByRole("textbox", { name: "Название поля Спринт" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await page.getByRole("button", { name: `Открыть задачу: ${a.title}`, exact: true }).click();
    await region.scrollIntoViewIfNeeded();
    await page.screenshot({ path: ".local/evidence/F012-links-desktop.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(region).toBeVisible();
    await region.scrollIntoViewIfNeeded();
    await page.screenshot({ path: ".local/evidence/F012-links-mobile.png", fullPage: true });
    const width = await panel.evaluate((el) => ({
      width: el.clientWidth,
      scroll: el.scrollWidth,
      overflow: [...el.querySelectorAll("*")]
        .filter((n) => n.getBoundingClientRect().right > el.getBoundingClientRect().right + 1)
        .map((n) => ({ tag: n.tagName, cls: n.className, width: n.getBoundingClientRect().width }))
        .slice(0, 8),
    }));
    console.log("F012 mobile geometry", JSON.stringify(width));
    expect(width.scroll <= width.width + 1).toBe(true);
    await page.screenshot({ path: ".local/evidence/F012-links-mobile.png", fullPage: true });
    await testInfo.attach("links-mobile", {
      path: ".local/evidence/F012-links-mobile.png",
      contentType: "image/png",
    });
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, pool);
  }
});
