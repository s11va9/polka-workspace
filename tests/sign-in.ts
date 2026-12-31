// Keycloak sign-in for browser tests: password, then the TOTP code every password login requires.
import { type Page } from "@playwright/test";
import { totp } from "./totp.js";
export async function signIn(page: Page, username: string) {
  await page.locator("#username").fill(username);
  await page.locator("#password").fill(process.env.POLKA_DEMO_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  const otp = page.locator("#otp");
  await otp.waitFor({ state: "visible" });
  // Generate only once the challenge is visible. Avoid changing the TOTP
  // step between filling the field and the browser submitting the form.
  const remaining = 30_000 - (Date.now() % 30_000);
  if (remaining < 2500) await new Promise((resolve) => setTimeout(resolve, remaining + 50));
  await otp.fill(totp());
  await page.locator("#kc-login").click();
}
