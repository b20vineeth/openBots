import { fileURLToPath } from "node:url"
import { defineConfig, devices } from "@playwright/test"

const port = Number(process.env.PLAYWRIGHT_STORYBOOK_PORT ?? 6006)
const baseURL = process.env.PLAYWRIGHT_STORYBOOK_URL ?? `http://127.0.0.1:${port}`
/**
 * Every page loads the whole preview bundle from the one dev server this config starts, and that server compiles
 * the module graph on demand. Playwright's default (half the cores, so six here) outruns it: pages stay on an
 * empty `#storybook-root`, or render before their styles apply, until the mount deadline expires. The same
 * stories render in seconds when fewer pages ask for them, so the suite caps the load instead of raising
 * timeouts that would hide the contention.
 */
const workers = Number(process.env.PLAYWRIGHT_STORYBOOK_WORKERS ?? (process.env.CI ? 2 : 3))

export function componentConfig(directory: string) {
  return defineConfig({
    // The preview renders nothing until its bundle and optimized dependencies exist, so the harness
    // proves one story renders before the first test navigates.
    globalSetup: fileURLToPath(new URL("./global-setup.ts", import.meta.url)),
    testDir: `${directory}/component-tests`,
    outputDir: `${directory}/component-tests/test-results`,
    timeout: 60_000,
    expect: { timeout: 10_000 },
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers,
    reporter: [["html", { outputFolder: `${directory}/component-tests/playwright-report`, open: "never" }], ["line"]],
    webServer: {
      // Storybook runs on Node: Bun 1.4.2's node:http crashes the server with an uncaught "write after end" when a
      // browser abandons pipelined requests (oven-sh/bun#40350, fixed in Bun 1.4.3).
      command: `bun run --cwd ${directory}/../storybook storybook -- --port ${port} --ci --no-open`,
      url: baseURL,
      // Never attach to a server this run did not start. A server on the port can belong to another
      // checkout at another commit: it serves that checkout's modules, so a test either asserts against
      // code that is not under test or loses its navigation when the foreign server reloads a page.
      // Run beside a long-lived server with PLAYWRIGHT_STORYBOOK_PORT set to a free port.
      reuseExistingServer: false,
      timeout: 120_000,
      // Vite reports dependency re-optimization ("optimized dependencies changed. reloading") on stdout; keep it in logs.
      stdout: "pipe",
    },
    use: {
      baseURL,
      trace: "on-first-retry",
      screenshot: "only-on-failure",
      // CI retries failures, so the retry records the video; local runs have no retries.
      video: process.env.CI ? "on-first-retry" : "retain-on-failure",
    },
    projects: [{ name: "components", use: { ...devices["Desktop Chrome"] } }],
  })
}
