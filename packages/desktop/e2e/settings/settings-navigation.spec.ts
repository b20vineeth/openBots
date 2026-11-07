import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"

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

let app: ElectronApplication
let page: Page
/** The throwaway profile's environment, which the backend it starts is stopped with. */
let env: NodeJS.ProcessEnv = {}
/** Every renderer error, so a context-provider failure is a test failure rather than a log line. */
const rendererErrors: string[] = []

const navItem = (name: string) => page.locator(".settings-nav").getByRole("tab", { name, exact: true })

async function applicationWindow() {
  return app.windows().find((window) => window.url().startsWith("oc://"))
}

/**
 * Marks the throwaway profile as past first launch, so the suite tests the shell instead of the
 * welcome dialog. The flag lives in the main-process store under the profile's userData root.
 */
function seedOnboarding(profile: string) {
  const userData = path.join(profile, "desktop")
  mkdirSync(userData, { recursive: true })
  writeFileSync(path.join(userData, "openbots.settings"), JSON.stringify({ firstLaunchOnboardingComplete: true }))
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer()
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as { port: number }).port
      probe.close(() => resolve(port))
    })
  })

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  const root = mkdtempSync(path.join(tmpdir(), "openbots-settings-e2e-"))
  seedOnboarding(root)
  env = {
    ...process.env,
    // A development build opens the developer debugging port, which a previous run's orphaned
    // process can still hold; an ephemeral port keeps each launch's connection its own.
    openbots_DESKTOP_REMOTE_DEBUGGING_PORT: "0",
    XDG_DATA_HOME: path.join(root, "data"),
    XDG_CONFIG_HOME: path.join(root, "config"),
    XDG_STATE_HOME: path.join(root, "state"),
    openbots_DESKTOP_TEST_ROOT: root,
    // The development CLI is its own channel, so it registers `service-local.json`; the application
    // must look for that file instead of the released channel's `service.json`.
    ...(cliDev ? { openbots_DESKTOP_CLI_DEV: cliDev, openbots_DESKTOP_SERVER_CHANNEL: "local" } : {}),
  }

  // This machine already runs an elected service on the default port, and a throwaway profile cannot
  // see that registration, so its own backend would find the port taken and the application would
  // stop on its start-up error. The profile's config names a free port instead, for the channel file
  // a development CLI reads as well as the released one.
  const port = await freePort()
  const serviceConfig = path.join(root, "config", "opencode")
  mkdirSync(serviceConfig, { recursive: true })
  for (const name of ["service.json", "service-local.json"])
    writeFileSync(path.join(serviceConfig, name), JSON.stringify({ port }))

  app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [main],
    env,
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
  await page.bringToFront()

  // A keypress sent before the shell has bound its shortcuts is dropped, so the open is retried
  // rather than assumed.
  await expect(async () => {
    await page.keyboard.press("Control+,")
    await expect(page.locator(".settings-screen")).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
})

test.afterAll(async () => {
  // A backend that never became ready can make the quit wait, which must not outlast the suite.
  const child = app?.process()
  await Promise.race([app?.close(), new Promise((resolve) => setTimeout(resolve, 20_000))]).catch(() => {})
  if (child && child.exitCode === null) child.kill("SIGKILL")
  // The backend belongs to this throwaway profile, so it is stopped here instead of being left
  // running for the next launch of the machine's own service to trip over.
  spawnSync(
    cliDev ? "bun" : bundledCli,
    [...(cliDev ? ["run", "--cwd", cliDev, "src/index.ts"] : []), "service", "stop"],
    { env, stdio: "pipe" },
  )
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
  await expect(page.getByText("No plugins configured.", { exact: true })).toBeVisible()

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
