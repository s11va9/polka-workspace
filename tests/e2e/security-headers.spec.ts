import { openFixturePage } from "../open-page.js";
import { test, expect } from "@playwright/test";
import { signIn } from "../sign-in.js";
// F-008: the web server's Content-Security-Policy blocks foreign scripts and framing without breaking
// sign-in and redirect, live updates, the collaborative editor or the mock-up with its theme.
test("the security policy leaves sign-in, editor and mock-up working without a single violation", async ({
  page,
}) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content.Security.Policy|Refused to/i.test(message.text())) violations.push(message.text());
  });
  const response = await page.goto("/");
  const policy = response?.headers()["content-security-policy"] ?? "";
  expect(policy).toContain("script-src 'self'");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(response?.headers()["x-frame-options"]).toBe("DENY");

  await signIn(page, "alice");
  await expect(page.getByTestId("working-shell")).toBeVisible();
  await openFixturePage(page);
  await expect(
    page.locator(".document-panel").getByRole("status", { name: "Сохранение документа" }),
  ).toHaveText("Сохранено");
  await page.goto("/concept");
  await expect(page.getByRole("heading", { name: "Продукт", exact: true })).toBeVisible();
  await page.getByLabel("Настройки внешнего вида").click();
  await page.getByRole("button", { name: "Тёмная тема" }).click();
  await expect(page.locator(".polka-concept")).toHaveAttribute("data-theme", "dark");
  expect(violations).toEqual([]);
});

test("built frontend negotiates compressed assets and keeps cache and security headers on HEAD", async ({
  request,
}) => {
  const index = await request.get("/", { headers: { "Accept-Encoding": "identity" } });
  const entry = (await index.text()).match(/<script\b[^>]*\bsrc="(\/assets\/[^"]+\.js)"/u)?.[1];
  expect(entry).toBeTruthy();
  const original = await request.get(entry!, { headers: { "Accept-Encoding": "identity" } });
  expect(original.ok()).toBe(true);
  const identity = await original.body();
  const policy = original.headers()["content-security-policy"];
  for (const [header, encoding] of [
    ["gzip, br", "br"],
    ["br;q=0.2, gzip;q=0.9", "gzip"],
    ["br;q=0, gzip;q=0", undefined],
  ] as const) {
    const headers = { "Accept-Encoding": header };
    const compressed = await request.get(entry!, { headers });
    expect(compressed.headers()["content-encoding"]).toBe(encoding);
    expect(compressed.headers().vary).toBe("Accept-Encoding");
    expect(await compressed.body()).toEqual(identity);
    const head = await request.head(entry!, { headers });
    expect(head.ok()).toBe(true);
    expect(await head.body()).toHaveLength(0);
    expect(head.headers()["content-length"]).toBe(compressed.headers()["content-length"]);
    expect(head.headers()["content-type"]).toBe(original.headers()["content-type"]);
    expect(head.headers()["content-encoding"]).toBe(encoding);
    expect(head.headers()["content-security-policy"]).toBe(policy);
    expect(head.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
  }
  expect((await request.get(entry!, { headers: { "Accept-Encoding": "*;q=0" } })).status()).toBe(406);
  expect(index.headers()["cache-control"]).toBe("no-cache");
  expect((await request.get("/polka-config.json")).headers()["cache-control"]).toBe("no-store");
});
