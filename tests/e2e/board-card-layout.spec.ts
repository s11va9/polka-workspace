import { test, expect, type Locator } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());
const box = async (l: Locator) => (await l.boundingBox())!;
test("board card keeps one footer shape, a centred sticker button and whole-control filter focus", async ({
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
    jwt = await token();
  const day = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.toLocaleDateString("sv");
  };
  const create = async (payload: Record<string, unknown>) =>
    TaskCardSchema.parse(
      await (
        await request("/api/v1/tasks", jwt, "POST", command({ projectId: p.projectId, ...payload }))
      ).json(),
    );
  try {
    // Short and long dates, with and without counters: the date must stay put in every combination.
    const full = await create({
      title: "Карточка со всем сразу",
      type: "feature",
      priority: "high",
      dueDate: day(30),
      assigneeIds: [FIXTURES.alice, FIXTURES.bob],
    });
    for (const text of ["Первый пункт", "Второй пункт"]) {
      const v = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${full.id}`, jwt)).json()).version;
      expect(
        (
          await request(`/api/v1/tasks/${full.id}/checklist`, jwt, "POST", {
            commandId: crypto.randomUUID(),
            expectedVersion: v,
            payload: { action: "add", text },
          })
        ).status,
      ).toBeLessThan(300);
    }
    await create({ title: "Подзадача", parentId: full.id });
    await create({ title: "Просрочена", dueDate: day(-2), assigneeIds: [FIXTURES.alice] });
    await create({ title: "Без срока", type: "bug" });
    // Opening a task lands on its project's board; closing the card leaves the board in view.
    await page.goto("/?task=" + full.key);

    await signIn(page, "alice");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    const card = (title: string) => page.getByTestId("task-row").filter({ hasText: title }).first();
    await expect(card("Карточка со всем сразу")).toBeVisible();
    for (const title of ["Карточка со всем сразу", "Просрочена"]) {
      const c = card(title),
        due = c.locator(".shell-task-due"),
        open = c.locator(".shell-task-open");
      // The date starts at the content edge, under the title, whatever else the footer holds.
      expect(Math.abs((await box(due)).x - (await box(open)).x)).toBeLessThanOrEqual(1);
    }
    const full$ = card("Карточка со всем сразу");
    const dueBox = await box(full$.locator(".shell-task-due"));
    const counters = await box(full$.locator(".task-structure-summary"));
    // Counters share the date's row and sit at the right edge.
    expect(Math.abs(counters.y + counters.height / 2 - (dueBox.y + dueBox.height / 2))).toBeLessThanOrEqual(
      2,
    );
    expect((await box(full$)).x + (await box(full$)).width - (counters.x + counters.width)).toBeLessThan(14);
    await expect(full$.locator(".shell-task-avatar")).toHaveCount(2);
    const lastAvatar = await box(full$.locator(".shell-task-avatar").last());
    expect(Math.abs(lastAvatar.x + lastAvatar.width - (counters.x + counters.width))).toBeLessThanOrEqual(1);
    await expect(full$.getByRole("button", { name: /Действия задачи/ })).toHaveCount(0);
    const title = full$.locator(".shell-task-open");
    const move = page.getByRole("menuitem", { name: "Перенести…", exact: true });
    await title.press("Shift+F10");
    await expect(move).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(move).toBeHidden();
    await expect(title).toBeFocused();
    await full$.locator(".shell-task-avatar").last().click({ button: "right" });
    await expect(move).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("task-card-panel")).toHaveCount(0);
    await page.getByRole("button", { name: "Настроить колонку Идеи", exact: true }).click();
    await expect(page.getByLabel("Название колонки Идеи", { exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Новая колонка", exact: true }).click();
    await expect(page.getByLabel("Название новой колонки")).toBeFocused();
    const state = page.getByLabel("Как учитывать задачи в новой колонке");
    expect((await box(state)).width).toBeGreaterThanOrEqual(130);
    await page.keyboard.press("Escape");
    await expect(card("Просрочена").locator(".shell-task-due")).toHaveClass(/overdue/);
    // Type, priority and stickers share one row of equal chips.
    const chips = full$.locator(".task-preview-meta > *");
    expect(
      new Set(await chips.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top))).size,
    ).toBe(1);
    await full$.hover();
    const plus = full$.getByRole("button", {
      name: "Прикрепить стикер: Карточка со всем сразу",
      exact: true,
    });
    await expect(plus).toBeVisible();
    const centre = await plus.evaluate((b) => {
      const r = b.getBoundingClientRect(),
        s = b.querySelector("svg")!.getBoundingClientRect();
      return [s.x + s.width / 2 - (r.x + r.width / 2), s.y + s.height / 2 - (r.y + r.height / 2)];
    });
    expect(Math.abs(centre[0]!)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(centre[1]!)).toBeLessThanOrEqual(0.5);
    await plus.click();
    await expect(page.getByRole("menuitem", { name: "Срок", exact: true })).toBeVisible();
    await page.screenshot({
      path: ".local/evidence/board-card-menu.png",
      animations: "disabled",
      clip: { ...(await box(full$)), height: 320 },
    });
    await page.keyboard.press("Escape");
    // Keyboard focus on a toolbar filter outlines the whole control, icon included.
    const filter = page.getByLabel("Фильтр по приоритету");
    await filter.focus();
    const wrapper = page.locator(".query-select-wrap", { has: filter });
    expect(await wrapper.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("solid");
    expect(await filter.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("none");
    await page.mouse.move(0, 0);
    await page.evaluate(() =>
      document.querySelectorAll(".shell-board, .board-column-tasks").forEach((e) => e.scrollTo(0, 0)),
    );
    await page.screenshot({ path: ".local/evidence/board-card-desktop.png", animations: "disabled" });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: ".local/evidence/board-card-mobile.png", animations: "disabled" });
  } finally {
    await page.close();
    await dropScratchProject(p.projectId, db);
  }
});
