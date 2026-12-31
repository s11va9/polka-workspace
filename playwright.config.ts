import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  // Work templates and recurrences are outside this MVP.
  // tests/e2e/templates.spec.ts covers F024 document templates and stays enabled.
  testIgnore: ["**/work-templates.spec.ts", "**/recurrences.spec.ts"],
  workers: 1,
  timeout: 60000,
  use: {
    // The existing scenarios address the Russian controls by their accessible names.
    // Language-specific scenarios override this setting in their own browser contexts.
    locale: "ru-RU",
    // Fail individual UI actions promptly and preserve time for cleanup and traces.
    actionTimeout: 12000,
    ignoreHTTPSErrors: process.env.POLKA_BROWSER_TLS === "1",
    launchOptions: {
      args: process.env.POLKA_BROWSER_HOST_RULES
        ? ["--host-resolver-rules=" + process.env.POLKA_BROWSER_HOST_RULES, "--no-proxy-server"]
        : [],
    },
    baseURL: process.env.WEB_URL ?? "http://localhost:4173",
    trace: "retain-on-failure",
  },
  reporter: [["list"], ["html", { open: "never" }]],
});
