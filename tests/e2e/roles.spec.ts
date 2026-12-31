import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { dropScratchProject } from "../helpers.js";
import { admin, createScratchUser, grantRealmRole } from "../keycloak-admin.js";
// S01 demo: a new employee signs in to an empty shelf, creates a project and becomes its manager;
// an administrator sees accounts and the journal, never the project. The scratch account uses the
// demo exemption so the test stays about roles (mfa-setup.spec.ts covers the second factor).
// Its own pool: other browser test files end the shared one in their afterAll.
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
test.afterAll(() => pool.end());
async function signIn(page: Page, username: string, password: string) {
  await page.goto("/");

  await page.locator("#username").fill(username);
  await page.locator("#password").fill(password);
  await page.locator("#kc-login").click();
  await expect(page.getByTestId("working-shell")).toBeVisible();
}
test("a new employee starts on an empty shelf, creates a project and an administrator sees only the journal", async ({
  page,
}) => {
  const user = await createScratchUser(undefined, { firstName: "Вера", lastName: "Новикова" });
  expect(user.response.status).toBe(201);
  expect((await grantRealmRole(user.id, "polka-demo")).status).toBe(204);
  await admin(`/users/${user.id}`, { method: "PUT", body: JSON.stringify({ requiredActions: [] }) });
  const name = "Проект " + randomUUID().slice(0, 8);
  const captureThemes = async (screen: string) => {
    const change = page.getByRole("button", { name: "Сменить тему", exact: true });
    for (const theme of ["light", "dark"]) {
      await expect(page.getByTestId("working-shell")).toHaveAttribute("data-theme", theme);
      await page.screenshot({ path: `.local/evidence/${screen}-${theme}.png`, animations: "disabled" });
      await change.click();
    }
  };
  try {
    await signIn(page, user.username, user.password);
    await expect(page.getByText("Полка пока пуста.")).toBeVisible();
    await captureThemes("new-account");
    await page.getByRole("textbox", { name: "Название проекта" }).fill(name);
    await page.getByRole("button", { name: "Создать проект" }).click();
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Участники", exact: true }).click();
    const me = page.getByTestId("member-row").filter({ hasText: "Вера Новикова" });
    await expect(me).toContainText("· вы");
    await me.getByRole("button", { name: "Настройки участника Вера Новикова" }).click();
    await expect(me.getByRole("combobox", { name: "Роль Вера Новикова" })).toHaveValue("manager");
    await expect(page.getByRole("button", { name: "Указать должность" })).toHaveCount(0);
    await me.getByRole("textbox", { name: "Должность Вера Новикова в проекте" }).fill("Инженер-сметчик");
    await me.getByRole("button", { name: "Сохранить должность Вера Новикова в проекте" }).click();
    await expect(me).toContainText("Инженер-сметчик");
    await page.screenshot({ path: ".local/evidence/UI-night-members.png" });
    await page.getByRole("button", { name: "Мой профиль" }).click();
    const profile = page.getByRole("article", { name: "Сведения о пользователе" });
    await expect(profile.getByRole("heading", { name: "Вера Новикова" })).toBeVisible();
    await expect(profile.getByRole("textbox")).toHaveCount(0);
    await expect(profile.getByText("Инженер-сметчик")).toHaveCount(0);
    await profile.getByRole("link", { name }).click();
    await page.getByRole("button", { name: "Участники", exact: true }).click();
    // The task form is there for a manager; administration is not.
    await page.getByRole("button", { name: /^Доска - / }).click();
    await expect(page.getByRole("button", { name: "Новая задача", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Администрирование" })).toHaveCount(0);

    await pool.query("UPDATE users SET global_role='admin' WHERE id=$1", [user.id]);
    await page.reload();
    await page.getByRole("button", { name: "Администрирование" }).click();
    await expect(page.getByTestId("user-row").filter({ hasText: user.username })).toBeVisible();
    await expect(page.getByTestId("journal-row").filter({ hasText: "создан проект" }).first()).toBeVisible();
    // The journal names the author but never the project.
    await expect(page.getByTestId("journal-row").filter({ hasText: name })).toHaveCount(0);
    await captureThemes("administration");
    await page.screenshot({ path: ".local/evidence/UI-night-admin.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: ".local/evidence/UI-night-admin-mobile.png" });
  } finally {
    const projects = await pool.query<{ id: string }>("SELECT id FROM projects WHERE name=$1", [name]);
    for (const { id } of projects.rows) {
      await dropScratchProject(id, pool);
    }
    await pool.query("UPDATE users SET global_role='user' WHERE id=$1", [user.id]);
    await admin(`/users/${user.id}`, { method: "DELETE" });
  }
});
