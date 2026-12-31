import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("separate workstreams use distinct fills in both themes and on the phone", async ({ page }) => {
  const { projectId } = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  const jwt = await token();
  try {
    await db.query("UPDATE projects SET name=$2 WHERE id=$1", [projectId, "Открытие читального зала"]);
    const plan = [
      ["Согласовать расстановку стеллажей", "01", "06"],
      ["Собрать стеллажи", "08", "17"],
      ["Расставить книги", "18", "23"],
      ["Утвердить схему навигации", "05", "11"],
      ["Смонтировать указатели", "14", "21"],
      ["Настроить бронирование мест", "11", "20"],
      ["Проверить запись читателей", "22", "26"],
      ["Подготовить программу открытия", "16", "28"],
    ] as const;
    const tasks = [];
    for (const [title, start, end] of plan) {
      const created = await request(
        "/api/v1/tasks",
        jwt,
        "POST",
        command({
          projectId,
          title,
          startDate: "2027-01-" + start,
          dueDate: "2027-01-" + end,
        }),
      );
      tasks.push(TaskCardSchema.parse(await created.json()));
    }
    for (const [from, to] of [
      [0, 1],
      [1, 2],
      [3, 4],
      [5, 6],
    ] as const) {
      const source = tasks[from]!;
      const saved = await request(
        "/api/v1/tasks/" + source.id + "/links",
        jwt,
        "POST",
        command({ action: "add", kind: "blocks", targetId: tasks[to]!.id }, source.version),
      );
      expect(saved.status).toBe(200);
    }
    await page.setViewportSize({ width: 1440, height: 940 });
    await page.goto("/?project=" + projectId + "&view=gantt");
    await signIn(page, "alice");
    const chart = page.getByLabel("Гантт задач");
    await chart.getByLabel("Начало шкалы Гантта").fill("01.01.2027");
    const rows = chart.locator(".gantt-row");
    await expect(rows.locator(".gantt-bar")).toHaveCount(plan.length);
    const check = async (label: string) => {
      const colors = await rows.evaluateAll((nodes) =>
        nodes.map((node) => ({
          title: node.querySelector(".gantt-title")?.textContent,
          fill: getComputedStyle(node.querySelector(".gantt-bar")!).backgroundColor,
        })),
      );
      const tones = plan.map(([name]) => colors.find((entry) => entry.title?.includes(name))?.fill);
      expect(tones.every((t) => t && !/transparent|rgba\(0, 0, 0, 0\)/.test(t))).toBe(true);
      expect(new Set(tones).size).toBe(4);
      const positions = await rows.locator(".gantt-chain-mark").evaluateAll((icons) =>
        icons.map((icon) => {
          const r = icon.getBoundingClientRect();
          const title = icon.closest(".gantt-title")!.getBoundingClientRect();
          return {
            end: Math.round(r.right),
            inside:
              r.left >= title.left &&
              r.right <= title.right &&
              r.top >= title.top &&
              r.bottom <= title.bottom,
          };
        }),
      );
      expect(positions).toHaveLength(7);
      expect(positions.every((p) => p.inside)).toBe(true);
      expect(new Set(positions.map((p) => p.end)).size).toBe(1);
      expect(tones).toEqual([tones[0], tones[0], tones[0], tones[3], tones[3], tones[5], tones[5], tones[7]]);
      await page.screenshot({
        path: ".local/evidence/ws13-chains-" + label + ".png",
        animations: "disabled",
      });
    };
    await page.mouse.move(1, 1);
    await check("light");
    await page.getByRole("button", { name: "Сменить тему", exact: true }).click();
    await expect(page.locator(".polka-shell")).toHaveAttribute("data-theme", "dark");
    await check("dark");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(rows.locator(".gantt-bar")).toHaveCount(plan.length);
    await check("phone");
  } finally {
    await page.close();
    await dropScratchProject(projectId, db);
  }
});
test("Gantt canonical FS warnings, manual dates, milestone, cycle refusal, zoom and mobile alternative", async ({
  page,
}) => {
  const f = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
      ],
      undefined,
      db,
    ),
    jwt = await token();
  try {
    await db.query("UPDATE projects SET name=$2 WHERE id=$1", [f.projectId, "План запуска"]);
    async function task(title: string, dates = {}) {
      return TaskCardSchema.parse(
        await (
          await request("/api/v1/tasks", jwt, "POST", command({ projectId: f.projectId, title, ...dates }))
        ).json(),
      );
    }
    const a = await task("Опубликовать релиз", {
        startDate: "2026-10-10",
        dueDate: "2026-10-14",
        assigneeIds: [FIXTURES.alice, FIXTURES.bob],
      }),
      b = await task("Запуск", {
        startDate: "2026-10-14",
        dueDate: "2026-10-18",
        assigneeIds: [FIXTURES.alice],
      });
    await task("Презентация", { milestone: true, dueDate: "2026-10-20" });
    await task("Обновить документацию", { startDate: "2026-10-21", dueDate: "2026-10-29" });
    await page.goto("/?task=" + a.key);

    await signIn(page, "alice");
    await expect(page.getByTestId("task-card-panel")).toBeVisible();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: "Гантт", exact: true }).click();
    const gantt = page.getByLabel("Гантт задач");
    const toolbar = gantt.locator(".gantt-toolbar");
    const chart = gantt.locator(".gantt-scroll");
    await expect(chart).toBeVisible();
    for (const width of [1920, 1440, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(toolbar.getByRole("button", { name: "Недели" })).toBeVisible();
      const filters = page.getByRole("group", { name: "Фильтры и поиск задач" });
      expect((await chart.boundingBox())!.y - (await filters.boundingBox())!.y).toBeLessThan(110);
      expect(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    const chartTop = (await chart.boundingBox())!.y;
    const help = toolbar.getByRole("button", { name: "Как читать план" });
    await help.click();
    await expect(gantt.getByRole("dialog", { name: "Как читать план" })).toBeVisible();
    expect((await chart.boundingBox())!.y).toBe(chartTop);
    await page.keyboard.press("Escape");
    await expect(help).toBeFocused();
    const calendar = toolbar.getByRole("button", { name: "Выбрать начало шкалы" });
    await calendar.click();
    await expect(page.getByRole("group", { name: "Выбор даты", exact: true })).toBeVisible();
    expect((await chart.boundingBox())!.y).toBe(chartTop);
    await page.keyboard.press("Escape");
    await gantt.getByLabel("Начало шкалы Гантта").fill("30.12.2026");
    await toolbar.getByRole("button", { name: "Дни", exact: true }).click();
    const december = gantt.locator(".gantt-scale-month").first().locator('[aria-hidden="true"]');
    await expect(december).toBeVisible();
    await expect(december).toHaveText("дек. 2026");
    await toolbar.getByRole("button", { name: "Недели" }).click();
    await gantt.getByLabel("Начало шкалы Гантта").fill("01.10.2026");
    await expect(
      gantt.getByRole("button", { name: "Веха: Презентация, 2026-10-20 — 2026-10-20", exact: true }),
    ).toBeVisible();
    await page.getByLabel("Поиск задач проекта").fill("Опубликовать релиз");
    await expect(gantt.locator(".gantt-row")).toHaveCount(1);
    await gantt.getByRole("button", { name: "FS-связь: Опубликовать релиз", exact: true }).click();
    let link = page.getByRole("dialog", { name: "Новая FS-связь" });
    await link.getByLabel("Найти задачу проекта").fill(b.key);
    await link.getByLabel("Следующая задача", { exact: true }).selectOption(b.id);
    await link.getByRole("button", { name: "Создать связь", exact: true }).click();
    await expect(link).toHaveCount(0);
    await page.getByRole("button", { name: "Сбросить фильтры", exact: true }).click();
    const deps = gantt.getByRole("region", { name: "FS-зависимости" });
    await expect(deps).toContainText("Конфликт FS");
    await gantt.getByRole("button", { name: "Даты: Запуск", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Даты задачи" });
    const concurrent = await request(
      "/api/v1/tasks/" + b.id,
      jwt,
      "PATCH",
      command({ dueDate: "2026-10-19" }, b.version),
    );
    expect(concurrent.status).toBe(200);
    await dialog.getByLabel("Начало периода").fill("15.10.2026");
    await dialog.getByRole("button", { name: "Сохранить даты", exact: true }).click();
    await expect(
      dialog.getByRole("button", { name: "Использовать текущую версию", exact: true }),
    ).toBeVisible();
    await expect(dialog.getByLabel("Начало периода")).toHaveValue("15.10.2026");
    await dialog.getByRole("button", { name: "Использовать текущую версию", exact: true }).click();
    await dialog.getByRole("button", { name: "Сохранить даты", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(deps).toContainText("Сроки согласованы");
    await gantt.getByRole("button", { name: "FS-связь: Запуск", exact: true }).first().click();
    link = page.getByRole("dialog", { name: "Новая FS-связь" });
    await link.getByLabel("Следующая задача", { exact: true }).selectOption(a.id);
    await link.getByRole("button", { name: "Создать связь", exact: true }).click();
    await expect(link.getByRole("alert")).toContainText("цикл");
    await page.keyboard.press("Escape");
    await expect(link).toHaveCount(0);
    for (const name of ["Дни", "Месяцы", "Недели"]) {
      await gantt.getByRole("button", { name, exact: true }).click();
      await expect(gantt.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
    }
    const after = TaskCardSchema.parse(await (await request("/api/v1/tasks/" + b.id, jwt)).json());
    expect(after.startDate).toBe("2026-10-15");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: ".local/evidence/F029-gantt.png", fullPage: true });
    const trace = gantt.locator(".gantt-row").filter({ hasText: a.title });
    const neighbour = gantt.locator(".gantt-row").filter({ hasText: b.title });
    await trace.locator(".gantt-title").hover();
    await expect(neighbour).toHaveAttribute("data-adjacent", "true");
    await expect(gantt.locator(".gantt-arrows path[data-direct]")).toHaveCount(1);
    await expect(gantt.locator(".gantt-row[data-adjacent]")).toHaveCount(1);
    await page.mouse.move(1, 1);
    await expect(gantt.locator(".gantt-row[data-adjacent]")).toHaveCount(0);
    await page.keyboard.press("Tab");
    await neighbour.locator(".gantt-title").focus();
    await expect(trace).toHaveAttribute("data-adjacent", "true");
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(gantt.getByRole("group", { name: "Отображение плана" })).toBeVisible();
    await expect(gantt.locator(".gantt-row")).toHaveCount(4);
    await expect(gantt.locator(".gantt-mobile-list")).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(toolbar.getByRole("button", { name: "Список задач", exact: true })).toBeVisible();
    expect(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(gantt.getByText("Сроки согласованы", { exact: true })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    const scale = gantt.locator(".gantt-grid");
    await expect(scale).toBeVisible();
    const label = gantt.locator(".gantt-label .gantt-title").filter({ hasText: a.title });
    const chainRow = gantt.locator(".gantt-row").filter({ hasText: a.title });
    const chainTone = await chainRow.getAttribute("data-chain");
    const fill = await chainRow.locator(".gantt-bar").evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(fill).not.toMatch(/transparent|rgba\(0, 0, 0, 0\)/);
    const independent = gantt.locator(".gantt-row").filter({ hasText: "Обновить документацию" });
    await expect(independent).toHaveAttribute("data-chain", "single");
    const plainFill = await independent
      .locator(".gantt-bar")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(plainFill).not.toMatch(/transparent|rgba\(0, 0, 0, 0\)/);
    expect(plainFill).not.toEqual(fill);
    await expect(chainRow.locator(".gantt-chain-mark")).toBeVisible();
    expect(chainTone).toBeTruthy();
    expect(chainTone).not.toBe("single");
    await expect(gantt.locator(".gantt-row").filter({ hasText: b.title })).toHaveAttribute(
      "data-chain",
      chainTone!,
    );
    await expect(gantt.locator(".gantt-row").filter({ hasText: "Презентация" })).toHaveAttribute(
      "data-chain",
      "single",
    );
    const firstWordFits = await label.evaluate((button) => {
      const range = document.createRange();
      range.setStart(button.firstChild!, 0);
      range.setEnd(button.firstChild!, "Опубликовать".length);
      return range.getClientRects().length === 1 && range.getBoundingClientRect().width <= button.clientWidth;
    });
    expect(firstWordFits).toBe(true);
    const weekWidth = (await scale.boundingBox())!.width;
    const fixed = (await gantt.locator(".gantt-label").first().boundingBox())!;
    const viewport = (await gantt.locator(".gantt-scroll").boundingBox())!;
    expect(viewport.width - fixed.width).toBeGreaterThan(viewport.width / 2);
    await gantt.getByRole("button", { name: "Действия задачи Запуск", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Запуск", exact: true })
      .getByRole("button", { name: "Изменить даты" })
      .click();
    await expect(page.getByRole("dialog", { name: "Даты задачи" })).toBeVisible();
    await page.keyboard.press("Escape");
    await gantt.getByRole("button", { name: "Дни", exact: true }).click();
    expect((await scale.boundingBox())!.width).toBeGreaterThan(weekWidth);
    const firstDate = gantt.locator(".gantt-scale-tick").first();
    const before = await firstDate.innerText();
    await gantt.getByRole("button", { name: "Следующий период Гантта" }).click();
    await expect(firstDate).not.toHaveText(before);
    await gantt.getByRole("button", { name: "Список задач", exact: true }).click();
    await expect(gantt.getByLabel("Начало шкалы Гантта")).toBeHidden();
    await expect(gantt.locator(".gantt-mobile-list article").first()).toBeVisible();
    await expect(gantt.locator(".gantt-row")).toHaveCount(0);
    await gantt.getByRole("button", { name: "Шкала", exact: true }).click();
    await expect(scale).toBeVisible();
    await page.screenshot({ path: ".local/evidence/F029-mobile.png", fullPage: true });
    await gantt.getByRole("button", { name: "Подробный план", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Весь проект", exact: true }).click();
    await gantt.getByRole("button", { name: "Показать период вехи: Презентация", exact: true }).click();
    await expect(gantt.locator(".gantt-focus")).toContainText("Презентация");
    await gantt.getByRole("button", { name: "Подробный план", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "По исполнителям", exact: true }).click();
    await gantt.getByLabel("Неделя нагрузки", { exact: true }).fill("12.10.2026");
    await expect(gantt.locator(".schedule-week-summary")).toContainText(
      "Уникальных задач: 2 · Совместных: 1",
    );
    await gantt.getByRole("button", { name: "Задачи за неделю: Алиса", exact: true }).click();
    await expect(gantt.locator(".week-drill")).toContainText(a.key);
    await expect(gantt.locator(".week-drill")).toContainText(b.key);
    await gantt
      .locator(".week-drill")
      .getByRole("button", { name: new RegExp(a.key) })
      .click();
    await expect(page.getByTestId("task-card-panel")).toContainText(a.key);
  } finally {
    await dropScratchProject(f.projectId, db);
  }
});
