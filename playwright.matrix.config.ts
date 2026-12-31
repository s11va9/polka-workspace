import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config.js";

// Keep the default configuration unchanged. Chromium runs the full regression suite;
// Firefox and WebKit run the working shell, roles and real task/document smoke scenarios.
// These are engine checks. They are not evidence of a run in Microsoft Edge or Apple Safari.
const critical = [
  "**/language.spec.ts",
  "**/working-shell.spec.ts",
  "**/roles.spec.ts",
  "**/workspace.spec.ts",
  "**/invitations.spec.ts",
];
export default defineConfig({
  ...base,
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], ...base.use, browserName: "chromium" },
    },
    {
      name: "firefox",
      testMatch: critical,
      use: { ...devices["Desktop Firefox"], ...base.use, browserName: "firefox", launchOptions: {} },
    },
    {
      name: "webkit",
      testMatch: critical,
      use: { ...devices["Desktop Safari"], ...base.use, browserName: "webkit", launchOptions: {} },
    },
  ],
});
