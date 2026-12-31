import { defineConfig } from "vitest/config";
// CLI root excludes do not reach inline projects. Keep both worker phases explicit here.
const jobSuites = [
  "tests/integration/documents/template-assets.spec.ts",
  "tests/integration/files/lifecycle.spec.ts",
  "tests/integration/notifications/notify.spec.ts",
  "tests/integration/notifications/fanout.spec.ts",
];
const phase = process.env.POLKA_TEST_JOB_PHASE;
if (phase !== undefined && phase !== "ordinary" && phase !== "jobs")
  throw new Error("Unknown POLKA_TEST_JOB_PHASE");
export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["tests/unit/**/*.spec.ts"] } },
      {
        test: {
          name: "integration",
          // tests/permissions: the cross-module access matrix of docs/architecture/permissions.md.
          include:
            phase === "jobs"
              ? jobSuites
              : ["tests/integration/**/*.spec.ts", "tests/permissions/**/*.spec.ts"],
          // F032 is outside the current MVP. Keep its historical suites for future rollout.
          // Canonical task/project factory tests and document templates remain in this gate.
          exclude: [
            "tests/integration/automation/templates.spec.ts",
            "tests/integration/automation/recurrences.spec.ts",
            ...(phase === "ordinary" ? jobSuites : []),
          ],
          fileParallelism: false,
          testTimeout: 30000,
          hookTimeout: 30000,
        },
      },
      {
        test: {
          name: "recovery",
          include: ["tests/recovery/**/*.spec.ts"],
          fileParallelism: false,
          testTimeout: 30000,
          hookTimeout: 30000,
        },
      },
      {
        test: {
          name: "storage",
          include: ["tests/storage/**/*.spec.ts"],
          fileParallelism: false,
          testTimeout: 60000,
          hookTimeout: 60000,
        },
      },
    ],
  },
});
