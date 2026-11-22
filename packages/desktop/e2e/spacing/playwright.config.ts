import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  timeout: 600_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["../support/evidence-reporter.ts", { feature: "spacing" }]],
  globalSetup: "../support/evidence-global-setup.ts",
  use: { screenshot: "only-on-failure" },
  outputDir: "artifacts/results",
})
