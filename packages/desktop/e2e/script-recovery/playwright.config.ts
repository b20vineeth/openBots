import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  // These scenarios kill real processes and restart the application, so they run one at a time and
  // never share a profile with another worker.
  timeout: 600_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["../support/evidence-reporter.ts", { feature: "script-recovery" }]],
  globalSetup: "../support/evidence-global-setup.ts",
  use: { screenshot: "only-on-failure" },
  outputDir: "artifacts/results",
  trace: "retain-on-failure",
  screenshot: "only-on-failure",
})
