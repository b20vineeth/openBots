import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  // The scenario drives the real application once and then ends it; the suite shares one profile.
  timeout: 300_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["../support/evidence-reporter.ts", { feature: "lifecycle" }]],
  globalSetup: "../support/evidence-global-setup.ts",
  use: { screenshot: "only-on-failure" },
  outputDir: "artifacts/results",
  // A failure is diagnosed from the run it happened in.
  trace: "retain-on-failure",
  screenshot: "only-on-failure",
})
