import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: ".",
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [["list"], ["../support/evidence-reporter.ts", { feature: "question-rail" }]],
  globalSetup: "../support/evidence-global-setup.ts",
  use: { screenshot: "only-on-failure", trace: "retain-on-failure" },
})
