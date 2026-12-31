import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { dropScratchProject } from "../helpers.js";
import { admin, createScratchUser, grantRealmRole } from "../keycloak-admin.js";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => pool.end());
async function account(name: string) {
  const user = await createScratchUser(undefined, { firstName: name, lastName: "Приглашения" });
  expect(user.response.status).toBe(201);
  expect((await grantRealmRole(user.id, "polka-demo")).status).toBe(204);
  await admin(`/users/${user.id}`, { method: "PUT", body: JSON.stringify({ requiredActions: [] }) });
  return user;
}
async function login(page: Page, user: Awaited<ReturnType<typeof account>>, path = "/") {
  await page.goto(path);

  await page.locator("#username").fill(user.username);
  await page.locator("#password").fill(user.password);
  await page.locator("#kc-login").click();
  await expect(page.getByTestId("working-shell")).toBeVisible();
}
async function project(page: Page) {
  const name = "Приглашения " + randomUUID().slice(0, 8);
  await page.getByRole("textbox", { name: "Название проекта" }).fill(name);
  await page.getByRole("button", { name: "Создать проект", exact: true }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  const row = (await pool.query<{ id: string }>("SELECT id FROM projects WHERE name=$1", [name])).rows[0]!;
  return { id: row.id, name };
}
async function cleanup(projectId: string | undefined, users: Awaited<ReturnType<typeof account>>[]) {
  if (projectId) {
    await dropScratchProject(projectId, pool);
  }
  for (const user of users) {
    await pool.query("UPDATE users SET global_role='user' WHERE id=$1", [user.id]);
    await admin(`/users/${user.id}`, { method: "DELETE" });
  }
}
test("a mailed deep link survives real OIDC login and joins only after explicit acceptance", async ({
  page,
  browser,
}) => {
  const owner = await account("Отправитель");
  const recipient = await account("Получатель");
  const recipientContext = await browser.newContext({
    baseURL: process.env.WEB_URL ?? "http://localhost:4173",
  });
  let created: { id: string; name: string } | undefined;
  try {
    await login(page, owner);
    created = await project(page);
    await page.getByRole("button", { name: "Пригласить", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Приглашения в проект" });
    await dialog
      .getByRole("textbox", { name: "Электронная почта", exact: true })
      .fill(recipient.username + "@polka.test");
    await dialog.getByRole("button", { name: "Отправить приглашение" }).click();
    await expect(dialog.getByTestId("project-invitation")).toContainText("Ждёт учётную запись");
    await expect(dialog.getByTestId("project-invitation")).toContainText("Письмо отправлено", {
      timeout: 15000,
    });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Пригласить", exact: true })).toBeFocused();
    const received = await recipientContext.newPage();
    await login(received, recipient, "/invitations");
    await expect(received).toHaveURL(/\/invitations$/);
    const invitation = received.getByTestId("my-invitation");
    await expect(invitation).toContainText(created.name);
    expect(
      (
        await pool.query("SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2", [
          created.id,
          recipient.id,
        ])
      ).rowCount,
    ).toBe(0);
    await received.reload();
    await expect(invitation).toContainText(created.name);
    await invitation.getByRole("button", { name: "Принять", exact: true }).click();
    await expect(received.getByRole("status").filter({ hasText: "Приглашение принято." })).toBeVisible();
    await expect(invitation).toHaveCount(0);
    expect(
      (
        await pool.query<{ role: string }>(
          "SELECT role FROM project_members WHERE project_id=$1 AND user_id=$2",
          [created.id, recipient.id],
        )
      ).rows,
    ).toEqual([{ role: "member" }]);
    await received.getByRole("button", { name: "К полке", exact: true }).click();
    await expect(received.getByRole("heading", { name: created.name, level: 1 })).toBeVisible();
  } finally {
    await recipientContext.close();
    await cleanup(created?.id, [owner, recipient]);
  }
});
test("invitation retries keep their command, cooldown is explained, administrators see no project, and revoke is real", async ({
  page,
}) => {
  const owner = await account("Руководитель");
  let created: { id: string; name: string } | undefined;
  const email = `invite-${randomUUID()}@polka.test`;
  const ids: string[] = [];
  let abort = true;
  try {
    await login(page, owner);
    created = await project(page);
    await page.route("**/api/v1/projects/*/invitations", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      ids.push((route.request().postDataJSON() as { commandId: string }).commandId);
      if (abort) {
        abort = false;
        return route.abort("connectionfailed");
      }
      return route.continue();
    });
    await page.getByRole("button", { name: "Пригласить", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Приглашения в проект" });
    await dialog.getByRole("textbox", { name: "Электронная почта", exact: true }).fill(email);
    await dialog.getByRole("combobox", { name: "Роль", exact: true }).selectOption("guest");
    await dialog.getByRole("button", { name: "Отправить приглашение" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Не удалось отправить приглашение");
    await expect(dialog.getByRole("textbox", { name: "Электронная почта", exact: true })).toHaveValue(email);
    // Closing and reopening a failed dialog still retries the same command, scoped to its project.
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Пригласить", exact: true }).click();
    await dialog.getByRole("textbox", { name: "Электронная почта", exact: true }).fill(email);
    await dialog.getByRole("combobox", { name: "Роль", exact: true }).selectOption("guest");
    await dialog.getByRole("button", { name: "Отправить приглашение" }).click();
    const row = dialog.getByTestId("project-invitation");
    await expect(row).toContainText("Гость");
    expect(ids.length).toBe(2);
    expect(ids[0]).toBe(ids[1]);
    await dialog.getByRole("textbox", { name: "Электронная почта", exact: true }).fill(email);
    await dialog.getByRole("button", { name: "Отправить приглашение" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(row).toHaveCount(1);
    await page.keyboard.press("Escape");
    await pool.query("UPDATE users SET global_role='admin' WHERE id=$1", [owner.id]);
    await page.reload();
    await page.getByRole("button", { name: "Администрирование", exact: true }).click();
    const requests = page.getByRole("region", { name: "Запросы на учётные записи" });
    await expect(requests).toContainText(email);
    await expect(requests).not.toContainText(created.name);
    await page
      .getByRole("navigation", { name: "Проекты на полке" })
      .getByRole("button", { name: created.name, exact: true })
      .click();
    await page.getByRole("button", { name: "Пригласить", exact: true }).click();
    await dialog
      .getByTestId("project-invitation")
      .getByRole("button", { name: "Отозвать", exact: true })
      .click();
    await expect(row).toContainText("Отозвано");
    expect(
      (
        await pool.query<{ state: string }>(
          "SELECT state FROM invitations WHERE project_id=$1 AND email=$2",
          [created.id, email],
        )
      ).rows,
    ).toEqual([{ state: "revoked" }]);
  } finally {
    await cleanup(created?.id, [owner]);
  }
});
