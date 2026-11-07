import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

/**
 * The real desktop application, not a fixture: the built main process, the production renderer, and the
 * backend the application starts for its own isolated profile. Only the profile is throwaway, so the
 * extension screens read an empty inventory and never the machine's own servers.
 */
const main = path.join(import.meta.dirname, "..", "..", "out", "main", "index.js")

// A development checkout has no bundled CLI until the desktop prebuild downloads one, so fall back to the
// CLI package's own sources. A packaged or prepared checkout keeps using its bundled backend.
const bundledCli = path.join(
  import.meta.dirname,
  "..",
  "..",
  "resources",
  process.platform === "win32" ? "openbots-cli.exe" : "openbots-cli",
)
const cliDev = existsSync(bundledCli)
  ? undefined
  : (process.env.openbots_DESKTOP_CLI_DEV ?? path.join(import.meta.dirname, "..", "..", "..", "cli"))

let app!: ElectronApplication
let page: Page
let backend!: ReturnType<typeof createIsolatedBackend>
/** Every renderer error, so a context-provider failure is a test failure rather than a log line. */
const rendererErrors: string[] = []

const navItem = (name: string) => page.locator(".settings-nav").getByRole("tab", { name, exact: true })

async function applicationWindow() {
  return app.windows().find((window) => window.url().startsWith("oc://"))
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  backend = createIsolatedBackend(cliDev)
  await backend.prepare()

  app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [main, ...backend.args],
    env: backend.env,
    timeout: 60_000,
  })

  const collect = (window: Page) => {
    window.on("pageerror", (error) => rendererErrors.push(error.message))
    window.on("console", (message) => {
      if (message.type() === "error") rendererErrors.push(message.text())
    })
  }
  // The splash window opens first; the application lives on its own scheme.
  await expect.poll(applicationWindow, { timeout: 90_000 }).toBeTruthy()
  page = (await applicationWindow())!
  app.on("window", collect)
  app.windows().forEach(collect)

  // The shell, not just the window: the extension screens are reached from the application itself.
  await expect(page.locator("body")).toContainText(/Projects|Welcome|Settings/, { timeout: 90_000 })
  await backend.capture()
  await page.bringToFront()

  // A keypress sent before the shell has bound its shortcuts is dropped, so the open is retried
  // rather than assumed.
  await expect(async () => {
    await page.keyboard.press("Control+,")
    await expect(page.locator(".settings-screen")).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
})

test.afterAll(async () => {
  // The controller closes only this application, stops only the PID this profile registered, and
  // proves the allocated port was released. It never runs a global service command.
  if (backend) await backend.dispose(app)
})

test("MCP Servers, Plugins, and Skills each open and stay on the extensions page", async () => {
  const screens = [
    { label: "MCP Servers", subtab: "mcps" },
    { label: "Plugins", subtab: "plugins" },
    { label: "Skills", subtab: "skills" },
  ] as const

  for (const screen of screens) {
    const item = navItem(screen.label)

    // The one connected server supplies the extension pages, so the items are authorized here.
    await expect(item).toBeEnabled()
    await item.click()

    // The sidebar value must select its own panel instead of resetting the collection to General:
    // the Extensions panel stays open and its subtab follows the item that was clicked.
    await expect(item).toHaveAttribute("aria-selected", "true")
    await expect(page.locator(".settings-extensions-tabs")).toBeVisible()
    await expect(page.locator(".settings-tab-title")).toHaveText("Extensions")
    await expect(
      page.locator(".settings-extensions-tabs").getByRole("tab").nth(screens.indexOf(screen)),
    ).toHaveAttribute("aria-selected", "true")
  }
})

test("the installed inventory renders its empty states instead of a blank panel", async () => {
  await navItem("Plugins").click()
  await expect(page.getByText("No plugins installed.", { exact: true })).toBeVisible()

  await navItem("Skills").click()
  // A throwaway profile has no plugins of its own, but skills can come from this machine's home
  // directory, so this asserts the catalog the panel states rather than an inventory of none.
  await expect(page.getByText("Available to all projects", { exact: true })).toBeVisible()
})

test("leaving Settings returns to the app, and reopening keeps the extension screens reachable", async () => {
  await navItem("Skills").click()
  await expect(navItem("Skills")).toHaveAttribute("aria-selected", "true")

  await page.keyboard.press("Escape")
  await expect(page.locator(".settings-screen")).toBeHidden()

  await page.keyboard.press("Control+,")
  await expect(page.locator(".settings-screen")).toBeVisible()
  await expect(navItem("MCP Servers")).toBeEnabled()
})

test("no renderer reported a context-provider error", () => {
  const providerErrors = rendererErrors.filter((message) => /context must be used within a context provider/i.test(message))

  expect(providerErrors).toEqual([])
})
