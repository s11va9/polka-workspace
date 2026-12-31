import { FIXTURES } from "../helpers.js";
import { openFixturePage } from "../open-page.js";
import { test, expect } from "@playwright/test";
import { signIn } from "../sign-in.js";
import { randomUUID } from "node:crypto";

test("short OIDC sessions preserve an offline draft and the editor across two token lifetimes", async ({
  page,
  browser,
}) => {
  test.skip(
    process.env.POLKA_SHORT_TOKEN_TEST !== "1",
    "Requires an isolated realm with a 60-second token lifespan",
  );
  test.setTimeout(200_000);
  let refreshes = 0;
  page.on("response", (response) => {
    if (
      response.url().endsWith("/protocol/openid-connect/token") &&
      response.ok() &&
      new URLSearchParams(response.request().postData() ?? "").get("grant_type") === "refresh_token"
    )
      refreshes++;
  });
  await page.goto("/");

  await signIn(page, "alice");
  await expect(page.getByTestId("working-shell")).toBeVisible();
  const lifespan = await page.evaluate(() => {
    const key = Object.keys(sessionStorage).find((item) => item.startsWith("oidc.user:"));
    if (!key) throw new Error("OIDC session is missing");
    const user = JSON.parse(sessionStorage.getItem(key)!) as { expires_at: number };
    return user.expires_at - Math.floor(Date.now() / 1000);
  });
  expect(lifespan).toBeGreaterThan(40);
  expect(lifespan).toBeLessThanOrEqual(60);
  await openFixturePage(page);
  const content = page.getByRole("textbox", { name: "Содержимое документа" });
  await expect(
    page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
  ).toHaveText("Сохранено");
  await content.evaluate((element) => {
    (window as Window & { polkaEditorElement?: Element }).polkaEditorElement = element;
  });
  const marker = "Черновик после обновления сессии " + randomUUID();
  await page.context().setOffline(true);
  await content.fill(marker);
  // The failed refresh and token expiry must not unmount Y.Doc or clear its text.
  await page.waitForTimeout(65_000);
  await expect(content).toContainText(marker);
  await expect(page.getByRole("alert").filter({ hasText: "Сессия" })).toContainText("Сессия");
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Повторить подключение" }).click();
  await expect(
    page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
  ).toHaveText("Сохранено");
  await expect.poll(() => refreshes).toBeGreaterThanOrEqual(1);
  // Also exercise a successful automatic refresh without leaving the document.
  await page.waitForTimeout(65_000);
  await expect.poll(() => refreshes).toBeGreaterThanOrEqual(2);
  await expect(content).toContainText(marker);
  expect(
    await content.evaluate(
      (element) => element === (window as Window & { polkaEditorElement?: Element }).polkaEditorElement,
    ),
  ).toBe(true);
  await content.press("End");
  await content.pressSequentially(" — обновлено");
  await expect(
    page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
  ).toHaveText("Сохранено");
  await page.getByRole("button", { name: "Проекты и задачи", exact: true }).click();
  await page.locator(`.overview-card a[href*="project=${FIXTURES.project}"]`).click();
  const observerContext = await browser.newContext();
  const observer = await observerContext.newPage();
  await observer.goto("/");

  await signIn(observer, "bob");
  await expect(observer.getByTestId("working-shell")).toBeVisible();
  const title = "После обновления токена " + randomUUID();
  await page.getByRole("button", { name: "Новая задача", exact: true }).click();
  await page.getByRole("textbox", { name: "Название новой задачи" }).fill(title);
  await page.getByRole("button", { name: "Добавить задачу" }).click();
  await observer.getByRole("button", { name: "Список", exact: true }).click();
  await page.getByRole("button", { name: "Список", exact: true }).click();
  const observed = observer.getByTestId("task-row").filter({ hasText: title });
  await expect(observed).toBeVisible();
  await observed.getByRole("combobox", { name: `Статус задачи ${title}`, exact: true }).selectOption("done");
  await expect(
    page
      .getByTestId("task-row")
      .filter({ hasText: title })
      .getByRole("combobox", { name: `Статус задачи ${title}`, exact: true }),
  ).toHaveValue("done");
  await observerContext.close();
  await page.reload();
  await openFixturePage(page);
  await expect(content).toContainText(marker + " — обновлено");
  await expect(
    page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
  ).toHaveText("Сохранено");
});
