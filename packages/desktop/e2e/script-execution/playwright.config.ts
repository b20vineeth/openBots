import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  // Every scenario drives the real application, backend, sandbox and Python once; the suite shares
  // one application and one project so approvals and evidence accumulate as a person's would.
  timeout: 420_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["../support/evidence-reporter.ts", { feature: "script-execution" }]],
  globalSetup: "../support/evidence-global-setup.ts",
  use: { screenshot: "only-on-failure" },
  outputDir: "artifacts/results",
  trace: "retain-on-failure",
  screenshot: "only-on-failure",
})
