import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema, TaskClocksSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("compact shared clocks survive reload and work on touch with one countdown control", async ({
  page,
}) => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    const t = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: f.projectId, title: "Таймеры карточки" }),
        )
      ).json(),
    );
    await page.goto("/?task=" + t.key);

    await signIn(page, "alice");
    await page.getByText("План и время", { exact: true }).click();
    let watch = page.getByLabel("Секундомер задачи");
    await watch.getByRole("button", { name: "Запустить", exact: true }).click();
    await expect(watch.getByRole("button", { name: "Пауза", exact: true })).toBeVisible();
    let cd = page.getByLabel("Обратный таймер задачи");
    await cd.getByLabel("Длительность обратного таймера в минутах").fill("2");
    await cd.getByRole("button", { name: "Запустить", exact: true }).click();
    await expect(cd.getByRole("button", { name: "Пауза", exact: true })).toBeVisible();
    await page.reload();
    await page.getByText("План и время", { exact: true }).click();
    watch = page.getByLabel("Секундомер задачи");
    cd = page.getByLabel("Обратный таймер задачи");
    await expect(watch.getByRole("button", { name: "Пауза", exact: true })).toBeVisible();
    await expect(cd.getByRole("button", { name: "Пауза", exact: true })).toBeVisible();
    await watch.getByRole("button", { name: "Пауза", exact: true }).click();
    await expect(watch.getByRole("button", { name: "Продолжить", exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await cd.getByRole("button", { name: "Пауза", exact: true }).click();
    await expect(cd.getByRole("button", { name: "Продолжить", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await cd.getByRole("button", { name: "Действия: обратный таймер" }).click();
    await page.getByRole("menuitem", { name: "Сбросить", exact: true }).click();
    await expect(cd.locator("output")).toHaveText("00:02:00");
    const values = TaskClocksSchema.parse(await (await request(`/api/v1/tasks/${t.id}/clocks`, jwt)).json());
    expect(values.clocks.every((x) => x.state === "paused")).toBe(true);
    await expect(page.getByRole("menuitem", { name: "Сбросить", exact: true })).toBeHidden();
    await page.screenshot({ path: ".local/evidence/task-clocks-mobile.png" });
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.screenshot({ path: ".local/evidence/task-clocks-desktop.png" });
    await page.evaluate(() => localStorage.setItem("polka.theme", "dark"));
    await page.reload();
    await page.getByText("План и время", { exact: true }).click();
    await expect(page.getByTestId("working-shell")).toHaveAttribute("data-theme", "dark");
    await expect(
      page.getByLabel("Обратный таймер задачи").getByRole("button", { name: "Продолжить", exact: true }),
    ).toBeVisible();
    await page.getByLabel("Таймеры задачи").scrollIntoViewIfNeeded();
    await page.screenshot({ path: ".local/evidence/task-clocks-dark.png" });
  } finally {
    await dropScratchProject(f.projectId, db);
  }
});
