import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { TaskCardSchema, type TaskCard } from "@polka/contracts";
import { scratchProject, dropScratchProject, FIXTURES, request, token } from "../helpers.js";
import { signIn } from "../sign-in.js";
// Its own pool: browser test files share one worker, and mfa-setup ends the shared one in its afterAll.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => pool.end());
async function setup(member = false) {
  const project = await scratchProject(
    [
      [FIXTURES.alice, member ? "member" : "manager"],
      [FIXTURES.bob, member ? "manager" : "member"],
    ],
    undefined,
    pool,
  );
  const jwt = await token();
  const response = await request("/api/v1/tasks", jwt, "POST", {
    commandId: randomUUID(),
    payload: { projectId: project.projectId, title: "Рабочая карточка " + randomUUID() },
  });
  expect(response.status).toBe(201);
  return { ...project, jwt, task: TaskCardSchema.parse(await response.json()) };
}
async function open(page: Page, task: TaskCard) {
  await page.goto(`/?task=${task.key}`);

  await signIn(page, "alice");
  await expect(page.getByTestId("task-card-panel")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`task=${task.key}`));
}
test("task card persists real fields, rich description, assignee and personal following", async ({
  page,
}) => {
  const data = await setup();
  try {
    await open(page, data.task);
    const panel = page.getByTestId("task-card-panel");
    const description = panel.getByRole("textbox", { name: "Описание задачи" });
    const toolbar = panel.locator(".task-rich-toolbar");
    await expect(toolbar).toBeHidden();
    await page.screenshot({ path: ".local/evidence/F-009-card-empty.png", fullPage: true });
    await description.focus();
    await expect(toolbar).toBeVisible();
    await panel.getByLabel("Тип", { exact: true }).selectOption("bug");
    await panel.getByRole("button", { name: "Приоритет", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Высокий" }).click();
    await panel.getByLabel("Срок задачи", { exact: true }).fill("2026-11-10");
    await panel.getByRole("textbox", { name: "Описание задачи" }).fill("Проверить доступность карточки");
    await panel.getByRole("button", { name: "Исполнители", exact: true }).click();
    await panel.getByRole("checkbox", { name: "Борис", exact: true }).check();
    await expect(panel.getByText("Изменения сохранены", { exact: true })).toBeVisible();
    const saved = TaskCardSchema.parse(
      await (await request(`/api/v1/tasks/${data.task.key}`, data.jwt)).json(),
    );
    expect(saved).toMatchObject({
      type: "bug",
      priority: "high",
      dueDate: "2026-11-10",
      assignees: [{ id: FIXTURES.bob }],
    });
    expect(JSON.stringify(saved.description)).toContain("Проверить доступность карточки");
    await panel.getByRole("button", { name: "Не следить", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Следить", exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Срок задачи", { exact: true })).toHaveValue("10.11.2026");
    await expect(page.getByRole("textbox", { name: "Описание задачи" })).toContainText(
      "Проверить доступность карточки",
    );
    await page.screenshot({ path: ".local/evidence/F-009-card-desktop.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const dialog = page.getByRole("dialog", { name: "Задача", exact: true });
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect
      .poll(async () => {
        const box = await dialog.boundingBox();
        return box ? box.x + box.width : Infinity;
      })
      .toBeLessThanOrEqual(391);
    expect((await dialog.boundingBox())?.x).toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: ".local/evidence/F-009-card-mobile.png", fullPage: false });
  } finally {
    await page.close();
    await dropScratchProject(data.projectId, pool);
  }
});
test("a former assignee can be removed without blocking unrelated autosaved changes", async ({ page }) => {
  const data = await setup();
  try {
    await open(page, data.task);
    const panel = page.getByTestId("task-card-panel");
    await panel.getByRole("button", { name: "Исполнители", exact: true }).click();
    const person = panel.getByRole("checkbox", { name: "Борис", exact: true });
    await expect(person).toBeVisible();
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      data.projectId,
      FIXTURES.bob,
    ]);
    await person.check();
    await page.keyboard.press("Escape");
    await expect(panel.getByText("Участник больше недоступен.", { exact: false })).toBeVisible();
    await panel.getByLabel("Срок задачи", { exact: true }).fill("2027-03-15");
    await expect
      .poll(
        async () =>
          TaskCardSchema.parse(await (await request("/api/v1/tasks/" + data.task.id, data.jwt)).json())
            .dueDate,
      )
      .toBe("2027-03-15");
    await panel.getByRole("button", { name: "Исполнители", exact: true }).click();
    const unavailable = panel.getByRole("checkbox", { name: /Недоступный участник/ });
    await unavailable.click();
    await expect(unavailable).toHaveCount(0);
    await expect(panel.getByText("Изменения сохранены", { exact: true })).toBeVisible();
  } finally {
    await page.close();
    await dropScratchProject(data.projectId, pool);
  }
});
test("a real version conflict and network retry preserve the task draft and command identity", async ({
  page,
}) => {
  const data = await setup();
  try {
    await open(page, data.task);
    const panel = page.getByTestId("task-card-panel");
    await panel.getByLabel("Срок задачи", { exact: true }).fill("2026-11-12");
    await panel.getByLabel("Срок задачи", { exact: true }).press("Tab");
    const other = await request(`/api/v1/tasks/${data.task.id}`, data.jwt, "PATCH", {
      commandId: randomUUID(),
      expectedVersion: data.task.version,
      payload: { dueDate: "2026-11-13", priority: "high" },
    });
    expect(other.status).toBe(200);
    await expect(panel.getByRole("alert")).toContainText("Ваш ввод сохранён");
    await expect(panel.getByLabel("Срок задачи", { exact: true })).toHaveValue("12.11.2026");
    await expect(panel.getByText("Конфликт версий", { exact: true })).toBeVisible();
    const commandIds: string[] = [];
    let abort = true;
    await page.route(`**/api/v1/tasks/${data.task.id}`, async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      commandIds.push((route.request().postDataJSON() as { commandId: string }).commandId);
      if (abort) {
        abort = false;
        const committed = await route.fetch();
        expect(committed.ok()).toBe(true);
        return route.abort("failed");
      }
      return route.continue();
    });
    await panel.getByRole("button", { name: "Применить мои изменения к новой версии" }).click();
    await expect(panel.getByRole("alert")).toContainText("Ваш ввод сохранён");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: `Открыть задачу: ${data.task.title}`, exact: true }).click();
    await expect(panel.getByLabel("Срок задачи", { exact: true })).toHaveValue("12.11.2026");
    await panel.getByRole("button", { name: "Повторить сохранение" }).click();
    await expect(panel.getByText("Изменения сохранены", { exact: true })).toBeVisible();
    expect(commandIds).toHaveLength(2);
    expect(commandIds[0]).toBe(commandIds[1]);
    const saved = TaskCardSchema.parse(
      await (await request(`/api/v1/tasks/${data.task.key}`, data.jwt)).json(),
    );
    expect(saved).toMatchObject({ dueDate: "2026-11-12", priority: "high", version: data.task.version + 2 });
  } finally {
    await page.close();
    await dropScratchProject(data.projectId, pool);
  }
});
test("late replies, invalid description and reduced permissions never discard unsent draft fields", async ({
  page,
}) => {
  const data = await setup(true);
  const managerJwt = await token("bob");
  let release: (() => void) | undefined;
  try {
    await open(page, data.task);
    const panel = page.getByTestId("task-card-panel");
    const text = "а".repeat(10001);
    await panel.getByRole("textbox", { name: "Описание задачи" }).fill(text);
    await expect(panel.getByText("Не сохранено", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await page.getByRole("button", { name: `Открыть задачу: ${data.task.title}`, exact: true }).click();
    await expect(panel.getByRole("textbox", { name: "Описание задачи" })).toHaveText(text);
    await expect(panel.getByText("Не сохранено", { exact: true })).toBeVisible();
    await page.context().setOffline(true);
    await panel.getByRole("textbox", { name: "Описание задачи" }).fill("Описание в черновике");
    await panel.getByLabel("Статус в карточке").selectOption("doing");
    async function deny(denied: string[]) {
      const members = (await (
        await request(`/api/v1/projects/${data.projectId}/members`, data.jwt)
      ).json()) as { userId: string; version: number }[];
      const actor = members.find((m) => m.userId === FIXTURES.alice)!;
      const result = await request(
        `/api/v1/projects/${data.projectId}/members/${actor.userId}`,
        managerJwt,
        "PATCH",
        { commandId: randomUUID(), expectedVersion: actor.version, payload: { denied } },
      );
      expect(result.status).toBe(200);
    }
    await deny(["edit_fields"]);
    await expect(panel.getByText("Нет сети. Изменения в черновике.")).toBeVisible();
    await page.context().setOffline(false);
    await expect(panel.getByLabel("Название задачи")).toBeDisabled();
    await expect(panel.getByText("Нет прав на сохранение этих изменений")).toBeVisible();
    await expect(panel.getByRole("textbox", { name: "Описание задачи" })).toHaveText("Описание в черновике");
    const partlySaved = TaskCardSchema.parse(
      await (await request(`/api/v1/tasks/${data.task.key}`, data.jwt)).json(),
    );
    expect(partlySaved.status).toBe("doing");
    expect(partlySaved.description).toBeNull();
    await deny([]);
    await expect(panel.getByLabel("Название задачи")).toBeEnabled();
    await expect(panel.getByText("Изменения сохранены", { exact: true })).toBeVisible();
    let fetched!: () => void;
    const ready = new Promise<void>((resolve) => {
      fetched = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`**/api/v1/tasks/${data.task.id}`, async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      const response = await route.fetch();
      fetched();
      await held;
      await route.fulfill({ response });
    });
    await panel.getByLabel("Название задачи").fill("Сохранённый заголовок");
    await ready;
    // Keep typing into the same field while its first PATCH has reached the server but has no reply.
    await panel.getByLabel("Название задачи").fill("Следующий заголовок");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    release!();
    await expect
      .poll(
        async () =>
          TaskCardSchema.parse(await (await request("/api/v1/tasks/" + data.task.id, data.jwt)).json()).title,
      )
      .toBe("Следующий заголовок");
  } finally {
    release?.();
    await page.close();
    await dropScratchProject(data.projectId, pool);
  }
});

test("reloading restores the draft and re-opening a clean card takes its current version", async ({
  page,
}) => {
  const data = await setup();
  try {
    await open(page, data.task);
    const panel = page.getByTestId("task-card-panel");
    const title = panel.getByRole("textbox", { name: "Название задачи" });
    await expect(panel.getByRole("button", { name: "Сохранить", exact: true })).toHaveCount(0);
    await expect(panel.getByRole("button", { name: "Отменить изменения" })).toHaveCount(0);
    const due = panel.getByLabel("Срок задачи", { exact: true });
    await due.fill("31.02.2030");
    await due.press("Tab");
    await expect(panel.getByText("Не сохранено", { exact: true })).toBeVisible();
    await page.reload();
    await expect(due).toHaveValue("31.02.2030");
    await expect(due).toHaveAttribute("aria-invalid", "true");
    expect(
      TaskCardSchema.parse(await (await request("/api/v1/tasks/" + data.task.id, data.jwt)).json()).dueDate,
    ).toBeNull();
    await due.fill("28.02.2030");
    await expect(panel.getByText("Изменения сохранены", { exact: true })).toBeVisible();
    await title.fill("Мой черновик");
    await page.reload();
    await expect(title).toHaveValue("Мой черновик");
    await expect(panel.getByText("Изменения сохранены", { exact: true })).toBeVisible();
    const path = "/api/v1/tasks/" + data.task.id;
    const current = TaskCardSchema.parse(await (await request(path, data.jwt)).json());
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    const changed = await request(path, data.jwt, "PATCH", {
      commandId: randomUUID(),
      expectedVersion: current.version,
      payload: { title: "Новая серверная версия" },
    });
    expect(changed.ok).toBe(true);
    await page.locator('[data-task-id="' + data.task.id + '"] .shell-task-open').click();
    await expect(title).toHaveValue("Новая серверная версия");
    await title.fill("Следующая правка");
    await page.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
    await expect
      .poll(async () => TaskCardSchema.parse(await (await request(path, data.jwt)).json()).title)
      .toBe("Следующая правка");
  } finally {
    await page.close();
    await dropScratchProject(data.projectId, pool);
  }
});

test("a task in My Work moves to an exact board column and keeps its card open", async ({ page }) => {
  const f = await setup();
  try {
    const assign = await request(`/api/v1/tasks/${f.task.id}`, f.jwt, "PATCH", {
      commandId: randomUUID(),
      expectedVersion: f.task.version,
      payload: { assigneeIds: [FIXTURES.alice] },
    });
    expect(assign.status).toBe(200);
    await page.goto("/?section=mywork");

    await signIn(page, "alice");
    await page.getByRole("button", { name: f.task.title, exact: true }).click();
    const card = page.getByTestId("task-card-panel");
    const trigger = card.getByRole("button", { name: "Перенести задачу в другую колонку" });
    await trigger.click();
    const move = page.getByRole("dialog", { name: "Перенести задачу", exact: true });
    await move.getByLabel("Колонка назначения").selectOption({ label: "На проверке" });
    await move.getByRole("button", { name: "Перенести", exact: true }).click();
    await expect(move).toBeHidden();
    await expect(trigger).toHaveText("На проверке");
    await expect(
      page.locator(".my-work-row").filter({ hasText: f.task.title }).locator(".my-work-column"),
    ).toHaveText("На проверке");
    await expect(card.getByLabel("Статус в карточке")).toHaveValue("doing");
    await expect(page).toHaveURL(/section=mywork/);
    await page.reload();
    await expect(trigger).toHaveText("На проверке");
    await trigger.click();
    await expect(move.getByLabel("Колонка назначения").locator("option:checked")).toHaveText("На проверке");
  } finally {
    await dropScratchProject(f.projectId, pool);
  }
});
