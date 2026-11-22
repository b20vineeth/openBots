import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  // Every scenario drives the real application and its backend once; the suite shares one profile.
  timeout: 300_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["../support/evidence-reporter.ts", { feature: "execution" }]],
  globalSetup: "../support/evidence-global-setup.ts",
  use: { screenshot: "only-on-failure" },
  outputDir: "artifacts/results",
  // A failure is diagnosed from the run it happened in: the trace and the screenshot that was on
  // screen at the moment, kept only when a scenario fails.
  trace: "retain-on-failure",
  screenshot: "only-on-failure",
})
