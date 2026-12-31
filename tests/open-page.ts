import type { Page } from "@playwright/test";
import { FIXTURES } from "./helpers.js";
export async function openFixturePage(page: Page) {
  await page.goto("/?page=" + FIXTURES.page);
}
