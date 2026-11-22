import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["../support/evidence-reporter.ts", { feature: "sidebar" }]],
  globalSetup: "../support/evidence-global-setup.ts",
  use: { screenshot: "only-on-failure" },
})
