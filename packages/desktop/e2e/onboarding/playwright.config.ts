import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  // Each test boots the real application, its backend, and in two cases a relaunch of the same profile.
  timeout: 300_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["../support/evidence-reporter.ts", { feature: "onboarding" }]],
  globalSetup: "../support/evidence-global-setup.ts",
  use: { screenshot: "only-on-failure" },
})
