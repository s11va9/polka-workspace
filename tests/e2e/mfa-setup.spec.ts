import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { FIXTURES } from "@polka/kernel";
import { admin, createScratchUser, grantRealmRole } from "../keycloak-admin.js";
import { totp } from "../totp.js";
// F-005: a new account cannot finish its first password login without TOTP and recovery codes,
// and a recovery code then replaces the TOTP code at a later login. Shared demo accounts of the
// dev stand (role polka-demo) sign in with the password alone.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
// Enrollment screens contain a QR secret and one-time codes, even for disposable accounts.
test.use({ trace: "off", video: "off", screenshot: "off" });
test.afterAll(() => pool.end());
async function password(page: Page, username: string, secret: string) {
  await page.goto("/");

  await page.locator("#username").fill(username);
  await page.locator("#password").fill(secret);
  await page.locator("#kc-login").click();
}
for (const [locale, language, label, filename] of [
  ["en-US", "en", "Sign-in language", "Polka-recovery-codes.txt"],
  ["ru-RU", "ru", "Язык входа", "Полка-коды-восстановления.txt"],
  ["zh-CN", "zh-CN", "登录语言", "波尔卡-恢复代码.txt"],
] as const) {
  test(
    "first login replaces a temporary password and enrolls TOTP and recovery codes in " + language,
    async ({ browser }) => {
      const user = await createScratchUser();
      expect(user.response.status).toBe(201);
      await pool.query("INSERT INTO users(id,organization_id,name) VALUES($1,$2,$3)", [
        user.id,
        FIXTURES.organization,
        "Новый сотрудник",
      ]);
      const first = await browser.newContext({ locale }),
        later = await browser.newContext({ locale });
      try {
        const temporary = randomBytes(24).toString("hex");
        const reset = await admin(`/users/${user.id}/reset-password`, {
          method: "PUT",
          body: JSON.stringify({ type: "password", value: temporary, temporary: true }),
        });
        expect(reset.status).toBe(204);
        const page = await first.newPage();
        await password(page, user.username, temporary);
        await page.locator("#password-new").fill(user.password);
        await page.locator("#password-confirm").fill(user.password);
        await page.locator("#password-confirm").press("Enter");
        await expect(page.locator("#totp")).toBeVisible();
        await expect(page.locator("#kc-totp-secret-qr-code")).toHaveAttribute("alt", /QR|二维码/);
        await page.locator("#totp").fill(totp(await page.locator("#totpSecret").inputValue()));
        await page.locator("#saveTOTPBtn").click();
        await expect(page.locator("input[name=generatedRecoveryAuthnCodes]")).toBeAttached();
        await expect(page.locator("html")).toHaveAttribute("lang", language);
        await expect(page.locator("#kc-current-locale-link")).toHaveAccessibleName(label);
        if (language === "zh-CN")
          await expect(page.locator("#kc-current-locale-link")).toHaveText("简体中文");
        await page.setViewportSize({ width: 320, height: 704 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          page.locator("#downloadRecoveryCodes").click(),
        ]);
        try {
          expect(download.suggestedFilename()).toBe(filename);
          expect(await download.failure()).toBeNull();
        } finally {
          await download.delete();
        }
        const codes = (await page.locator("input[name=generatedRecoveryAuthnCodes]").inputValue()).split(",");
        expect(codes.length).toBeGreaterThanOrEqual(10);
        await expect(page.locator("#saveRecoveryAuthnCodesBtn")).toBeDisabled();
        await page.locator("#kcRecoveryCodesConfirmationCheck").check();
        await page.locator("#saveRecoveryAuthnCodesBtn").click();
        await expect(page.getByTestId("working-shell")).toBeVisible();

        const next = await later.newPage();
        await password(next, user.username, user.password);
        await expect(next.locator("#otp")).toBeVisible();
        await next.setViewportSize({ width: 320, height: 704 });
        await next.locator("#reset-login").hover();
        expect(await next.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await next.locator("#try-another-way").click();
        await next
          .getByText(/Recovery|Резервн|Восстанов|恢复/i)
          .first()
          .click();
        await next.locator("#recoveryCodeInput").fill(codes[0]!);
        await next.locator("#kc-login").click();
        await expect(next.getByTestId("working-shell")).toBeVisible();
      } finally {
        await first.close();
        await later.close();
        await admin(`/users/${user.id}`, { method: "DELETE" });
        await pool.query("DELETE FROM users WHERE id=$1", [user.id]).catch(() => undefined);
      }
    },
  );
}
test("a shared demo account signs in with the password alone", async ({ page }) => {
  const user = await createScratchUser();
  expect(user.response.status).toBe(201);
  // Like the imported demo accounts: the role and no pending required actions.
  expect((await grantRealmRole(user.id, "polka-demo")).status).toBe(204);
  await admin(`/users/${user.id}`, { method: "PUT", body: JSON.stringify({ requiredActions: [] }) });
  await pool.query("INSERT INTO users(id,organization_id,name) VALUES($1,$2,$3)", [
    user.id,
    FIXTURES.organization,
    "Демо",
  ]);
  try {
    await password(page, user.username, user.password);
    await expect(page.getByTestId("working-shell")).toBeVisible();
    await expect(page.locator("#otp")).toHaveCount(0);
  } finally {
    await admin(`/users/${user.id}`, { method: "DELETE" });
    await pool.query("DELETE FROM users WHERE id=$1", [user.id]).catch(() => undefined);
  }
});
