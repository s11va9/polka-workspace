import { test, expect, type Page } from "@playwright/test";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { TaskCardSchema, TeamResultSchema } from "@polka/contracts";
import { scratchProject, dropScratchProject, command, FIXTURES, request, token } from "../helpers.js";
import { signIn } from "../sign-in.js";

const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
test.afterAll(() => db.end());
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const fits = async (page: Page) =>
  expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
    .toBeLessThanOrEqual(1);
const shot = async (page: Page, name: string) =>
  page.screenshot({ path: ".local/evidence/ws13-" + name + ".png", animations: "disabled" });

test("from a filtered list and My work to the real, deep board card, with and without motion", async ({
  page,
}) => {
  const { projectId } = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  try {
    await db.query("UPDATE projects SET name=$2 WHERE id=$1", [projectId, "Сеть библиотек"]);
    await db.query(
      `INSERT INTO tasks (id,organization_id,project_id,title,created_by,start_date,due_date)
       SELECT gen_random_uuid(),$1,$2,'Перенос фонда '||n,$3,DATE '2027-01-02',DATE '2027-01-31'
       FROM generate_series(1,151) n`,
      [FIXTURES.organization, projectId, FIXTURES.alice],
    );
    const tasks = await db.query<{ id: string; board_id: string; column_id: string; version: number }>(
      "SELECT id,board_id,column_id,version FROM tasks WHERE project_id=$1 ORDER BY board_rank,id",
      [projectId],
    );
    const target = tasks.rows[99]!;
    const title = "Проверить новую картотеку";
    const updated = await request(
      "/api/v1/tasks/" + target.id,
      await token(),
      "PATCH",
      command(
        { assigneeIds: [FIXTURES.alice], title, startDate: "2002-01-01", dueDate: "2002-01-31" },
        target.version,
      ),
    );
    expect(updated.status).toBe(200);
    const task = TaskCardSchema.parse(await updated.json());
    await page.goto("/?project=" + projectId + "&board=" + target.board_id + "&view=list");
    await signIn(page, "alice");
    const search = page.getByRole("textbox", { name: "Поиск задач проекта" });
    await search.fill(task.key);
    const jump = button(page, "Показать на доске: " + title);
    await expect(jump).toBeVisible();
    await shot(page, "list");
    await jump.click();
    const card = page.locator(`[data-task-id="${task.id}"]`);
    await expect(card).toHaveClass(/board-card-found/);
    await expect(card).toBeInViewport({ ratio: 0.9 });
    await expect(card.locator(".shell-task-open")).toBeFocused();
    expect(await card.evaluate((node) => getComputedStyle(node).animationIterationCount)).toBe("2");
    await expect(card).not.toHaveClass(/board-card-found/);
    await button(page, "Предыдущие задачи").click();
    await expect(page.getByTestId("task-row")).toHaveCount(100);
    await button(page, "Предыдущие задачи").click();
    await expect(page.getByTestId("task-row")).toHaveCount(144);
    await button(page, "Ещё задачи").click();
    await expect(page.getByTestId("task-row")).toHaveCount(151);
    expect(
      await page.getByTestId("task-row").evaluateAll((nodes) => nodes.map((el) => el.dataset.taskId)),
    ).toEqual(tasks.rows.map((row) => row.id));
    await button(page, "Вернуть фильтры").click();
    await expect(search).toHaveValue(task.key);
    await expect(page.getByTestId("task-row")).toHaveCount(1);
    await button(page, "Моя работа").click();
    const info = button(page, "Открыть сведения: " + title);
    await expect(info).toBeVisible();
    await info.click();
    await expect(page.getByTestId("task-card-panel")).toContainText(task.key);
    await button(page, "Закрыть задачу").click();
    await expect(info).toBeVisible();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await fits(page);
    await expect(jump).toBeInViewport();
    await jump.click();
    await expect(card).toHaveClass(/board-card-found/);
    await expect(card).toBeInViewport({ ratio: 0.85 });
    expect(await card.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
    await fits(page);
    await shot(page, "reduced-focus");
  } finally {
    await page.close();
    await dropScratchProject(projectId, db);
  }
});

test("the project form hides the mobile drawer and cancellation returns focus to its opener", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/?project=" + FIXTURES.project);
  await signIn(page, "alice");
  const nav = button(page, "Открыть навигацию");
  await nav.click();
  const drawer = page.locator(".shell-navigation-dialog");
  const opener = drawer.getByRole("button", { name: "Новый проект", exact: true });
  await opener.click();
  const create = page.getByRole("dialog", { name: "Новый проект" });
  const name = create.getByLabel("Название проекта");
  await expect(name).toBeFocused();
  await name.fill("Обновление фонда");
  await expect(drawer).toHaveCSS("opacity", "0");
  await expect(drawer).toHaveCSS("pointer-events", "none");
  await expect(create).toHaveCSS("opacity", "1");
  await fits(page);
  await shot(page, "create-over-nav");
  await create.getByRole("button", { name: "Отмена" }).click();
  await expect(create).toBeHidden();
  await expect(drawer).toHaveCSS("opacity", "1");
  await expect(opener).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(nav).toBeFocused();
});

test("a colleague leaves while the owner renames the team on a phone", async ({ page }) => {
  const project = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    db,
  );
  const original = "Редакция " + randomUUID().slice(0, 6);
  const updated = "Книжная редакция " + randomUUID().slice(0, 6);
  let teamId: string | undefined;
  try {
    const [a, b] = await Promise.all([token(), token("bob")]);
    const path = "/api/v1/teams";
    const created = await request(
      path,
      a,
      "POST",
      command({
        action: "create",
        memberIds: [FIXTURES.alice, FIXTURES.bob],
        name: original,
      }),
    );
    const team = TeamResultSchema.parse(await created.json());
    teamId = team.teamId;
    await page.setViewportSize({ width: 360, height: 760 });
    await page.goto("/?section=teams");
    await signIn(page, "alice");
    await button(page, "Изменить команду " + original).click();
    const edit = page.getByRole("dialog", { name: "Изменить команду" });
    const input = edit.getByLabel("Название команды");
    await input.fill(updated);
    // Send a real leave request in the gap between submit and the server's
    // version check. Both commands go through the normal application API.
    let left = false;
    await page.route("**" + path, async (route) => {
      if (!left && route.request().method() === "POST") {
        left = true;
        const leave = await request(
          path,
          b,
          "POST",
          command({ action: "leave", teamId: team.teamId, expectedVersion: team.version }),
        );
        expect(leave.status).toBe(200);
      }
      await route.continue();
    });
    const save = edit.getByRole("button", { name: "Сохранить", exact: true });
    await save.click();
    const refresh = button(page, "Обновить состав");
    await expect(refresh).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(input).toHaveValue(updated);
    await fits(page);
    await shot(page, "team-review-phone");
    await refresh.click();
    await expect(input).toHaveValue(updated);
    await expect(edit.getByRole("checkbox", { name: "Борис" })).not.toBeChecked();
    await save.click();
    const result = page.getByRole("article", { name: updated });
    await expect(result).toContainText("1 участник");
    await expect(result).not.toContainText("Борис");
    await page.reload();
    await expect(result).toContainText("1 участник");
  } finally {
    await page.close();
    if (teamId) await db.query("DELETE FROM teams WHERE id=$1", [teamId]);
    await dropScratchProject(project.projectId, db);
  }
});

test("global team, project rosters, read-only profiles, overview and invitation fields", async ({ page }) => {
  const common = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    db,
  );
  const own = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  const name = "Издательская группа " + randomUUID().slice(0, 4);
  try {
    await db.query("UPDATE projects SET name=$2 WHERE id=$1", [common.projectId, "Библиотека на набережной"]);
    await db.query("UPDATE projects SET name=$2 WHERE id=$1", [own.projectId, "Электронный архив"]);
    const jwt = await token();
    const result = await request(
      "/api/v1/tasks",
      jwt,
      "POST",
      command({
        projectId: common.projectId,
        title: "Подготовить каталог",
        startDate: "2020-09-01",
        dueDate: "2020-11-30",
      }),
    );
    expect(result.status).toBe(201);
    await page.goto("/?section=overview");
    await signIn(page, "alice");
    const overview = page.getByRole("region", { name: "Обзор проектов" });
    const card = overview.getByRole("article", { name: "Библиотека на набережной" });
    await expect(card).toContainText("Есть просрочка");
    await expect(card.getByRole("progressbar")).toHaveAttribute("max", "1");
    await expect(card.locator("time").first()).toHaveAttribute("datetime", "2020-09-01");
    await expect(card.locator("time").nth(1)).toHaveAttribute("datetime", "2020-11-30");
    await shot(page, "overview");
    await overview.getByLabel("Состояние проектов").selectOption("late");
    await expect(overview.getByText("Электронный архив")).toHaveCount(0);
    await overview.getByRole("button", { name: "Создать проект" }).click();
    const create = page.getByRole("dialog", { name: "Новый проект" });
    await expect(create.getByLabel("Название проекта")).toBeFocused();
    await shot(page, "new-project");
    await page.keyboard.press("Escape");
    await expect(create).toHaveCount(0);
    await button(page, "Команды").click();
    await button(page, "Создать команду").click();
    const editor = page.getByRole("dialog", { name: "Новая команда" });
    await editor.getByLabel("Название команды").fill(name);
    await editor.getByRole("checkbox", { name: "Борис" }).click();
    await expect(editor.getByRole("checkbox", { name: "Борис" })).toBeChecked();
    await shot(page, "team-editor");
    await editor.getByRole("button", { name: "Создать команду" }).click();
    const team = page.getByRole("article", { name });
    await expect(team).toContainText("2 участника");
    await page.reload();
    await expect(team).toContainText("Борис");
    await shot(page, "teams");
    await button(page, "Сменить тему").click();
    await page.setViewportSize({ width: 320, height: 780 });
    await expect(team.getByRole("link", { name: "Профиль: Борис" })).toBeInViewport();
    await fits(page);
    await shot(page, "teams-dark-phone");
    await team.getByRole("link", { name: "Профиль: Борис" }).click();
    const profile = page.getByRole("article", { name: "Сведения о пользователе" });
    await expect(profile.getByRole("textbox")).toHaveCount(0);
    await expect(profile).not.toContainText("Электронный архив");
    await expect(profile).toContainText(name);
    await fits(page);
    await shot(page, "person-dark-phone");
    await page.setViewportSize({ width: 1280, height: 840 });
    await button(page, "Сменить тему").click();
    await profile.getByRole("link", { name: "Библиотека на набережной" }).click();
    await button(page, "Открыть участников проекта").click();
    const filter = page.getByRole("combobox", { name: "Команда в проекте" });
    await filter.selectOption({ label: name + " · 2" });
    await expect(page.getByTestId("member-row")).toHaveCount(2);
    await shot(page, "project-teams");
    await page.setViewportSize({ width: 360, height: 800 });
    await fits(page);
    await shot(page, "project-teams-phone");
    await page.getByTestId("member-row").first().getByRole("button", { name, exact: true }).click();
    await expect(filter).toHaveValue("");
    await page.setViewportSize({ width: 1280, height: 840 });
    await page.getByLabel("Найти участника").fill("Борис");
    await expect(page.getByTestId("member-row")).toHaveCount(1);
    await button(page, "Пригласить").click();
    const invitations = page.getByRole("dialog", { name: "Приглашения в проект" });
    await expect(invitations.getByRole("textbox", { name: "Электронная почта" })).toBeVisible();
    await expect(invitations.getByRole("combobox", { name: "Роль" })).toBeVisible();
    // Read both boxes in the same frame so the dialog's opening scale cannot
    // change between measurements. Check the physical height as well.
    const [email, role] = await invitations.locator(".invitation-form").evaluate((form) =>
      ["input", "select"].map((selector) => {
        const el = form.querySelector<HTMLElement>(selector)!;
        const { height, y } = el.getBoundingClientRect();
        return { height, y, layoutHeight: el.offsetHeight };
      }),
    );
    expect(email!.layoutHeight).toBe(40);
    expect(role).toEqual(email);
    await shot(page, "invitation");
    await page.keyboard.press("Escape");
    await button(page, "Электронный архив").click();
    await button(page, "Участники").click();
    await filter.selectOption({ label: name + " · 1" });
    await expect(page.getByTestId("member-row")).toHaveCount(1);
    await expect(page.getByTestId("member-row")).not.toContainText("Борис");
    await button(page, "Команды").click();
    await button(page, "Изменить команду " + name).click();
    const edit = page.getByRole("dialog", { name: "Изменить команду" });
    await edit.getByRole("button", { name: "Убрать из команды: Борис" }).click();
    await edit.getByRole("button", { name: "Сохранить" }).click();
    await expect(team).toContainText("1 участник");
    await button(page, "Архивировать команду " + name).click();
    await page
      .getByRole("dialog", { name: "Архивировать команду?" })
      .getByRole("button", { name: "Архивировать", exact: true })
      .click();
    await expect(team).toHaveCount(0);
  } finally {
    await page.close();
    await db.query("DELETE FROM teams WHERE name=$1 AND owner_id=$2", [name, FIXTURES.alice]);
    await dropScratchProject(own.projectId, db);
    await dropScratchProject(common.projectId, db);
  }
});
