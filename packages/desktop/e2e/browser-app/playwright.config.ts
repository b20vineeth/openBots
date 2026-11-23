import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  // Every scenario launches the real application, its isolated backend and a local site once.
  timeout: 420_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["../support/evidence-reporter.ts", { feature: "browser-app" }]],
  globalSetup: "../support/evidence-global-setup.ts",
  use: { screenshot: "only-on-failure" },
  outputDir: "artifacts/results",
  trace: "retain-on-failure",
  screenshot: "only-on-failure",
})
