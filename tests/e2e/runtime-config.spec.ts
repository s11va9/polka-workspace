import { openFixturePage } from "../open-page.js";
import { test, expect } from "@playwright/test";
import { signIn } from "../sign-in.js";
import { randomUUID } from "node:crypto";

test.use({ ignoreHTTPSErrors: false });

test("runtime hostnames keep OIDC callback, API and document on the configured deployment", async ({
  page,
}) => {
  test.skip(process.env.POLKA_RUNTIME_HOST_TEST !== "1", "Requires the alternate-hostname check environment");
  const web = new URL(process.env.WEB_URL!);
  expect(web.protocol).toBe("https:");
  expect(web.hostname).not.toMatch(/^(localhost|127\.0\.0\.1|\[::1\])$/u);
  const sockets = new Set<string>();
  page.on("websocket", (socket) => {
    socket.once("framereceived", () => sockets.add(new URL(socket.url()).origin));
  });
  await page.goto("/");
  await expect(page.locator("#username")).toBeVisible();
  const login = new URL(page.url());
  expect(login.searchParams.get("redirect_uri")).toBe(new URL("/auth/callback", web).href);
  await Promise.all([
    page.waitForRequest((request) => {
      const url = new URL(request.url());
      return url.origin === web.origin && url.pathname === "/auth/callback" && url.searchParams.has("code");
    }),
    signIn(page, "alice"),
  ]);
  await expect(page.getByTestId("working-shell")).toBeVisible();
  await expect(page).toHaveURL(web.href);
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
  const publicConfig = await page.evaluate(async () => {
    const response = await fetch("/polka-config.json");
    return { cache: response.headers.get("cache-control"), data: await response.json() };
  });
  expect(publicConfig.cache).toContain("no-store");
  expect(Object.keys(publicConfig.data).sort()).toEqual([
    "apiURL",
    "collabURL",
    "eventsURL",
    "oidcAuthority",
    "oidcClientId",
    "uploadURL",
  ]);
  const { apiURL, uploadURL, eventsURL, collabURL, oidcAuthority, oidcClientId } = publicConfig.data;
  for (const endpoint of [apiURL, uploadURL, oidcAuthority])
    expect(new URL(endpoint).protocol).toBe("https:");
  for (const endpoint of [eventsURL, collabURL]) expect(new URL(endpoint).protocol).toBe("wss:");
  expect(login.origin).toBe(new URL(oidcAuthority).origin);
  expect(login.searchParams.get("client_id")).toBe(oidcClientId);
  await expect.poll(() => sockets.has(new URL(eventsURL).origin)).toBe(true);

  const title = "Другие адреса " + randomUUID();
  await page.getByRole("button", { name: "Новая задача", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Новая задача" });
  await dialog.getByRole("textbox", { name: "Название новой задачи" }).fill(title);
  const [created] = await Promise.all([
    page.waitForResponse(
      (response) => response.url() === apiURL + "/api/v1/tasks" && response.request().method() === "POST",
    ),
    dialog.getByRole("button", { name: "Добавить задачу", exact: true }).click(),
  ]);
  expect(created.status()).toBe(201);
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("task-row").filter({ hasText: title })).toBeVisible();

  await openFixturePage(page);
  const saved = page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" });
  await expect(saved).toHaveText("Сохранено");
  await expect.poll(() => sockets.has(new URL(collabURL).origin)).toBe(true);
  const content = page.getByRole("textbox", { name: "Содержимое документа" });
  await content.fill(title);
  await expect(saved).toHaveText("Сохранено");
  await page.reload();
  await expect(saved).toHaveText("Сохранено");
  await expect(content).toContainText(title);
  expect(new URL(page.url()).origin).toBe(web.origin);
});
