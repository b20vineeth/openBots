import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

/**
 * The real desktop application, not a fixture: the built main process, the production renderer, and the
 * backend the application starts for its own isolated profile. Only the profile is throwaway, so the
 * extension screens read an empty inventory and never the machine's own servers.
 */
const main = path.join(import.meta.dirname, "..", "..", "out", "main", "index.js")

// E2E always runs the CLI from this checkout. A downloaded or stale `resources/openbots-cli-dev`
// carries its own build channel and registration directory, so preferring it silently tested an
// older server against the current desktop. The desktop's production main and renderer are still
// the real built application; only the backend comes from source.
const cliDev = process.env.openbots_DESKTOP_CLI_DEV ?? path.join(import.meta.dirname, "..", "..", "..", "cli")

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
  // The title bar is present on every route, including the empty-project state, so readiness does
  // not depend on translated copy that changes as the home screen evolves.
  await expect(page.locator('[data-slot="titlebar-v2"]')).toBeVisible({ timeout: 90_000 })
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

    // Each extension item selects a real panel labelled by the item. The single-server shell renders
    // the subtab directly rather than behind a wrapper titled "Extensions".
    await expect(item).toHaveAttribute("aria-selected", "true")
    await expect(page.getByRole("tabpanel", { name: screen.label, exact: true })).toBeVisible()
  }
})

test("the installed inventory renders its empty states instead of a blank panel", async () => {
  await navItem("Plugins").click()
  await expect(page.getByText("No plugins installed", { exact: true })).toBeVisible()

  await navItem("Skills").click()
  // A throwaway profile has no plugins of its own, but skills can come from this machine's home
  // directory, so this asserts the catalog the panel states rather than an inventory of none.
  await expect(page.getByText("Available to all projects", { exact: true })).toBeVisible()
})

test("the plugins screen renders its inventory controls and keeps extension navigation intact", async () => {
  await navItem("Plugins").click()

  await expect(page.getByRole("heading", { name: "Plugins", exact: true })).toBeVisible()
  await expect(page.getByRole("searchbox", { name: /Search plugins/ })).toBeVisible()
  const filters = page.getByRole("group", { name: "Filter by status" })
  for (const label of ["All", "Active", "Failed"] as const)
    await expect(filters.getByRole("button", { name: label, exact: true })).toBeVisible()
  await expect(page.getByText("No plugins installed", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled()

  // The screenshot is the real Electron renderer. The settings theme reads the root attribute, so both
  // schemes can be captured without changing the profile's saved preference.
  const artifacts = path.join(import.meta.dirname, "artifacts")
  mkdirSync(artifacts, { recursive: true })

  for (const scheme of ["dark", "light"] as const) {
    await page.evaluate((value) => {
      document.documentElement.dataset.colorScheme = value
      document.documentElement.style.colorScheme = value
    }, scheme)
    await page.waitForTimeout(150)
    await page.screenshot({ path: path.join(artifacts, `plugins-overview-${scheme}.png`) })
  }

  await page.evaluate(() => {
    document.documentElement.dataset.colorScheme = "dark"
    document.documentElement.style.colorScheme = "dark"
  })

  await navItem("MCP Servers").click()
  await expect(navItem("MCP Servers")).toHaveAttribute("aria-selected", "true")
  await expect(page.getByRole("tabpanel", { name: "MCP Servers", exact: true })).toBeVisible()

  await navItem("Skills").click()
  await expect(navItem("Skills")).toHaveAttribute("aria-selected", "true")
  await expect(page.getByRole("tabpanel", { name: "Skills", exact: true })).toBeVisible()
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

test("the empty project state reaches the core settings screens", async () => {
  await page.keyboard.press("Escape")
  await expect(page.locator(".settings-screen")).toBeHidden()
  // An isolated profile has no projects, so this is the state that previously did not satisfy the
  // readiness expression even though the shell had finished loading.
  await expect(page.locator('[data-slot="titlebar-v2"]')).toBeVisible()

  await page.keyboard.press("Control+,")
  await expect(page.locator(".settings-screen")).toBeVisible()

  for (const label of ["General", "Appearance", "Agents", "Browser"] as const) {
    const item = navItem(label)
    await expect(item).toBeEnabled()
    await item.click()
    await expect(item).toHaveAttribute("aria-selected", "true")
    await expect(page.locator(".settings-content")).toBeVisible()
  }
})

test("production Settings manages extensions and reports the execution boundary", async () => {
  await page.keyboard.press("Escape")
  await expect(page.locator(".settings-screen")).toBeHidden()
  await page.keyboard.press("Control+,")
  await expect(page.locator(".settings-screen")).toBeVisible()

  // The page used to be registered only under `import.meta.env.DEV`, so a production build had no
  // way to manage an installed extension at all.
  await navItem("Extensions").click()
  await expect(page.getByRole("heading", { name: "Extensions", exact: true })).toBeVisible()
  await expect(
    page.getByText("No installed extension declares a capability. Built-in extensions are trusted by their installation."),
  ).toBeVisible()

  const artifacts = path.join(import.meta.dirname, "artifacts")
  mkdirSync(artifacts, { recursive: true })
  await page.screenshot({ path: path.join(artifacts, "extensions-settings-production.png"), fullPage: true })
})

test("no renderer reported a context-provider error", () => {
  const providerErrors = rendererErrors.filter((message) => /context must be used within a context provider/i.test(message))

  expect(providerErrors).toEqual([])
})
