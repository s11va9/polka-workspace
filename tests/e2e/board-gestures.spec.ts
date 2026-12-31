import { test, expect, type CDPSession } from "@playwright/test";
import { Pool } from "pg";
import { command, dropScratchProject, FIXTURES, request, scratchProject, token } from "../helpers.js";
import { signIn } from "../sign-in.js";
import { BoardSchema, ColumnSchema, BoardSnapshotSchema } from "@polka/contracts";

const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => db.end());

async function touchDrag(cdp: CDPSession, x: number, to: number, y: number) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 12; i++)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + ((to - x) * i) / 12, y }],
    });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
test("board pans on empty space and persists mouse and touch column order around an archived column", async ({
  browser,
}) => {
  const { projectId } = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 1440, height: 900 } });
  try {
    const jwt = await token();
    const [board] = BoardSchema.array().parse(
      await (await request("/api/v1/projects/" + projectId + "/boards", jwt)).json(),
    );
    const columnsPath = "/api/v1/boards/" + board!.id + "/columns";
    const columns = ColumnSchema.array().parse(await (await request(columnsPath, jwt)).json());
    const archived = columns.find((col) => col.name === "На проверке")!;
    const removed = await request(
      "/api/v1/projects/" + projectId + "/board-commands",
      jwt,
      "POST",
      command({ action: "archiveColumn", boardId: board!.id, columnId: archived.id }, board!.version),
    );
    expect(removed.ok).toBe(true);
    await page.goto("/?project=" + projectId);

    await signIn(page, "alice");
    const canvas = page.locator(".shell-board");
    await expect(canvas).toHaveAttribute("data-arrange", "true");
    const region = (name: string) => canvas.getByRole("region", { name: "Колонка " + name, exact: true });
    await region("В работе").getByRole("button", { name: "Добавить задачу" }).click();
    const create = page.getByRole("dialog", { name: "Новая задача" });
    await expect(create).toContainText("В работе");
    await expect(create.getByLabel("Колонка новой задачи")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Новая задача", exact: true }).click();
    await expect(create.getByLabel("Колонка новой задачи")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Сохранённые фильтры" })).toHaveCount(0);
    const original = columns.filter((col) => !col.archived && col.id !== archived.id).map((col) => col.id);
    const order = () =>
      canvas
        .locator("[data-column-id]")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-column-id")));
    await region("Идеи").locator("header h2").hover();
    const first = (await region("Идеи").locator("header h2").boundingBox())!;
    const second = (await region("В работе").boundingBox())!;
    await page.mouse.move(first.x + 18, first.y + first.height / 2);
    await page.mouse.down();
    await page.mouse.move(second.x + second.width * 0.8, first.y + first.height / 2, { steps: 14 });
    await page.mouse.up();
    const reordered = [original[1], original[0], ...original.slice(2)];
    await expect.poll(order).toEqual(reordered);
    await page.reload();
    await expect.poll(order).toEqual(reordered);
    const persisted = ColumnSchema.array().parse(await (await request(columnsPath, jwt)).json());
    expect(persisted[archived.position]?.id).toBe(archived.id);
    await page.setViewportSize({ width: 700, height: 850 });
    const cdp = await page.context().newCDPSession(page);
    const empty = (await region("В работе").locator(".board-column-tasks").boundingBox())!;
    await touchDrag(cdp, empty.x + empty.width * 0.85, empty.x + 12, empty.y + empty.height * 0.5);
    await expect.poll(() => canvas.evaluate((node) => node.scrollLeft)).toBeGreaterThan(40);
    const view = (await canvas.boundingBox())!;
    await touchDrag(cdp, view.x + 35, view.x + 320, empty.y + empty.height * 0.5);
    await expect.poll(() => canvas.evaluate((node) => node.scrollLeft)).toBeLessThan(3);
    const heading = (await region("В работе").locator("header h2").boundingBox())!;
    const next = (await region("Идеи").boundingBox())!;
    await touchDrag(cdp, heading.x + 22, next.x + next.width * 0.8, heading.y + heading.height / 2);
    await expect.poll(order).toEqual(original);
    const snapshot = BoardSnapshotSchema.parse(
      await (await request("/api/v1/boards/" + board!.id, jwt)).json(),
    );
    expect(snapshot.columns.map((c) => c.id)).toEqual(original);
    await page.setViewportSize({ width: 390, height: 844 });
    await canvas.evaluate((node) => {
      node.scrollLeft = 0;
    });
    const narrow = (await canvas.boundingBox())!;
    const handle = (await region("Идеи").locator("header h2").boundingBox())!;
    const y = handle.y + handle.height / 2;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: handle.x + 16, y }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: narrow.x + narrow.width - 7, y }],
    });
    await expect.poll(() => canvas.evaluate((node) => node.scrollLeft)).toBeGreaterThan(180);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(order).not.toEqual(original);
  } finally {
    await page.close();
    await dropScratchProject(projectId, db);
  }
});

test("retrying task creation keeps its original column if it was archived after the first request", async ({
  page,
}) => {
  const { projectId } = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  try {
    const jwt = await token();
    const [board] = BoardSchema.array().parse(
      await (await request("/api/v1/projects/" + projectId + "/boards", jwt)).json(),
    );
    const columns = ColumnSchema.array().parse(
      await (await request("/api/v1/boards/" + board!.id + "/columns", jwt)).json(),
    );
    const selected = columns.find((column) => column.name === "На проверке")!;
    await page.goto("/?project=" + projectId);

    await signIn(page, "alice");
    const region = page.getByRole("region", { name: "Колонка На проверке", exact: true });
    await region.getByRole("button", { name: "Добавить задачу" }).click();
    const dialog = page.getByRole("dialog", { name: "Новая задача" });
    await dialog.getByLabel("Название новой задачи").fill("Повтор создания в исходной колонке");
    const sent: { commandId: string; payload: { columnId: string } }[] = [];
    await page.route("**/api/v1/tasks", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      sent.push(route.request().postDataJSON());
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ code: "unavailable", message: "Повторите" }),
      });
    });
    const submit = dialog.getByRole("button", { name: "Добавить задачу", exact: true });
    await submit.click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await page.keyboard.press("Escape");
    const archive = await request(
      "/api/v1/projects/" + projectId + "/board-commands",
      jwt,
      "POST",
      command({ action: "archiveColumn", boardId: board!.id, columnId: selected.id }, board!.version),
    );
    expect(archive.ok).toBe(true);
    await page.getByRole("button", { name: "Моя работа", exact: true }).click();
    await page.getByRole("button", { name: "Проекты и задачи", exact: true }).click();
    await page.locator(`.overview-card a[href*="project=${projectId}"]`).click();
    await expect(region).toHaveCount(0);
    await page.getByRole("button", { name: "Новая задача", exact: true }).click();
    await submit.click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]!.payload.columnId).toBe(selected.id);
  } finally {
    await page.close();
    await dropScratchProject(projectId, db);
  }
});
