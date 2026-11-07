import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"

/**
 * Project Settings in the real desktop application: the built main process, the production renderer and the
 * backend the application starts for its own throwaway profile. The projects are created through the
 * sidebar the way a person creates them, so the entry point under test is the one that ships.
 */
const main = path.join(import.meta.dirname, "..", "..", "out", "main", "index.js")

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
let root = ""
let env: NodeJS.ProcessEnv = {}
/** Every renderer error, so a broken context provider fails the suite instead of logging quietly. */
const rendererErrors: string[] = []

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer()
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as { port: number }).port
      probe.close(() => resolve(port))
    })
  })

const settings = () => page.getByTestId("settings-screen")
const projects = () => page.getByRole("navigation", { name: "Projects" })
/** The sidebar row of one project, whatever its expanded state is. */
const projectRow = (name: string) => projects().locator("[data-project-row]").filter({ hasText: name })
const settingsEntry = () => page.getByRole("menuitem", { name: "Project Settings", exact: true })

async function applicationWindow() {
  return app.windows().find((window) => window.url().startsWith("oc://"))
}

/** Launches the application in the current profile and waits until its own shell is on screen. */
async function launch() {
  // Every development build shares the dev channel's Chromium profile, and a second instance exits before
  // its window exists. This run gets a profile of its own so it never depends on, or fights, another one.
  app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [main, `--user-data-dir=${path.join(root, "userdata")}`],
    env,
  })

  const collect = (window: Page) => {
    window.on("pageerror", (error) => rendererErrors.push(error.message))
    window.on("console", (message) => {
      if (message.type() === "error") rendererErrors.push(message.text())
    })
  }

  await expect.poll(applicationWindow, { timeout: 60_000 }).toBeTruthy()
  page = (await applicationWindow())!
  app.on("window", collect)
  app.windows().forEach(collect)
  await page.bringToFront()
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

/**
 * The profile's own service config, so its backend binds a port this run chose instead of the channel's
 * default port, which the machine's long-running service already holds.
 *
 * The CLI reads it from the global app directory (`$XDG_CONFIG_HOME/opencode`), not from the application
 * identifier: a file under any other name is never read and the launch falls back to the default port.
 */
async function writeServicePort() {
  const config = path.join(root, "config", "opencode")
  mkdirSync(config, { recursive: true })
  for (const name of ["service.json", "service-local.json"])
    writeFileSync(path.join(config, name), JSON.stringify({ port: await freePort() }))
}

/**
 * Stops this profile's backend, so a relaunch starts from a released port and leaves no child behind.
 * The environment scopes the CLI to the throwaway profile, never the machine's elected service.
 */
function stopService() {
  spawnSync(
    cliDev ? "bun" : bundledCli,
    [...(cliDev ? ["run", "--cwd", cliDev, "src/index.ts"] : []), "service", "stop"],
    { env, stdio: "pipe", timeout: 20_000 },
  )
}

/**
 * Closes the application without letting a backend-delayed quit hang the suite. The process is killed only
 * after the bounded close, and only when this suite still owns it.
 */
async function closeApplication() {
  const current = app

  if (!current) return
  const child = current.process()
  await Promise.race([current.close(), new Promise((resolve) => setTimeout(resolve, 20_000))]).catch(() => {})
  if (child.exitCode === null) child.kill("SIGKILL")
  stopService()
}

/**
 * Boots the application and waits for its shell. A free port is released before the application's own
 * backend binds it, so an attempt can lose the race to a backend that is still exiting; each attempt gets
 * a port of its own instead of failing the run.
 */
async function boot() {
  await expect(async () => {
    await closeApplication()
    await writeServicePort()
    await launch()
    await expect(page.locator("body")).toContainText(/Projects|Welcome|Settings/, { timeout: 30_000 })
    await expect(projects()).toBeVisible({ timeout: 30_000 })
  }).toPass({ timeout: 240_000 })
}

/** Creates a project from the sidebar's create menu, which is the only path a user has. */
async function createProject(name: string) {
  await page.getByRole("button", { name: "Create Project", exact: true }).click()
  await page.getByRole("menuitem", { name: "New Project", exact: true }).click()

  const dialog = page.getByRole("dialog", { name: "Create Project" })
  await expect(dialog).toBeVisible()
  await page.getByLabel("Project name").fill(name)
  await dialog.getByRole("button", { name: "Create Project", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(projectRow(name)).toBeVisible()
}

/** Opens the three-dot menu of a project, the way the row exposes it on hover. */
async function openProjectMenu(name: string) {
  await projectRow(name).getByRole("button", { name: "More options", exact: true }).click()
  await expect(page.getByRole("menu")).toBeVisible()
}

async function openProjectSettings(name: string) {
  await openProjectMenu(name)
  await settingsEntry().click()
  await expect(settings()).toBeVisible()
  await expect(settings().getByRole("heading", { name: "Edit project", exact: true })).toBeVisible()
  await expect(settings().getByRole("textbox", { name: "Project name", exact: true })).toHaveValue(name)
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), "openbots-project-settings-"))
  seedOnboarding(root)
  // An inherited `openbots_*` variable (a port, a channel) points the application at another service, which
  // is what makes a throwaway profile fail on a port this run never chose.
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("openbots_")))
  env = {
    ...inherited,
    // A development build opens the developer debugging port, which an orphaned process could still hold.
    openbots_DESKTOP_REMOTE_DEBUGGING_PORT: "0",
    XDG_DATA_HOME: path.join(root, "data"),
    XDG_CONFIG_HOME: path.join(root, "config"),
    XDG_STATE_HOME: path.join(root, "state"),
    openbots_DESKTOP_TEST_ROOT: root,
    ...(cliDev ? { openbots_DESKTOP_CLI_DEV: cliDev, openbots_DESKTOP_SERVER_CHANNEL: "local" } : {}),
  }

  // The machine already runs an elected service on the default port and this profile cannot see its
  // registration, so the profile's own backend is given a port of its own.
  await boot()
})

test.afterAll(async () => {
  await closeApplication()
})

test("the sidebar offers Project Settings instead of Edit Project, and its four tabs open", async () => {
  await createProject("Alpha project")

  await openProjectMenu("Alpha project")
  for (const item of ["New Chat", "Project Settings", "Pin Project", "Remove Project"])
    await expect(page.getByRole("menuitem", { name: item, exact: true })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "Edit Project", exact: true })).toHaveCount(0)

  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)

  await openProjectSettings("Alpha project")

  // General is the tab the project screen opens on.
  const selected = (name: string) =>
    expect(settings().getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true")
  await selected("General")

  await settings().getByRole("tab", { name: "Permissions", exact: true }).click()
  await selected("Permissions")
  await expect(settings().getByRole("heading", { name: "AI Action Permissions", exact: true })).toBeVisible()

  await settings().getByRole("tab", { name: "Activity", exact: true }).click()
  await selected("Activity")
  await expect(settings().getByRole("heading", { name: "Permission activity", exact: true })).toBeVisible()

  await settings().getByRole("tab", { name: "Skills", exact: true }).click()
  await selected("Skills")
  await expect(settings().getByRole("heading", { name: "Skills", exact: true })).toBeVisible()

  // Back to chat leaves settings on the chat surface it came from.
  await settings().getByRole("button", { name: "Back to chat", exact: true }).click()
  await expect(settings()).toBeHidden()
  await expect(projects()).toBeVisible()
})

test("each project opens its own settings instead of another project's", async () => {
  await createProject("Beta project")

  await openProjectSettings("Alpha project")
  await settings().getByRole("tab", { name: "Skills", exact: true }).click()
  await settings().getByRole("button", { name: "Back to chat", exact: true }).click()
  await expect(settings()).toBeHidden()

  await openProjectSettings("Beta project")
  await expect(settings().getByRole("tab", { name: "General", exact: true })).toHaveAttribute("aria-selected", "true")
})

test("Project Settings stays reachable in a compact window", async () => {
  // The compact window is measured on the chat surface, whose sidebar carries the project rows.
  await settings().getByRole("button", { name: "Back to chat", exact: true }).click()
  await expect(settings()).toBeHidden()

  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith("oc://"))
    window?.setContentSize(900, 800)
  })
  await expect
    .poll(() => page.evaluate(() => window.innerWidth))
    .toBeLessThanOrEqual(900)

  // The narrow window may show the sidebar as its icon rail; the project rows live in the expanded one.
  if (!(await projectRow("Beta project").isVisible()))
    await page.getByRole("button", { name: "Toggle sidebar" }).first().click()
  await expect(projectRow("Beta project")).toBeVisible()

  await openProjectSettings("Beta project")
  for (const name of ["General", "Permissions", "Activity", "Skills"])
    await expect(settings().getByRole("tab", { name, exact: true })).toBeVisible()

  // The compact layout must not push the screen sideways.
  await expect
    .poll(() => settings().evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBeLessThanOrEqual(1)

  await settings().getByRole("button", { name: "Back to chat", exact: true }).click()
  await expect(settings()).toBeHidden()

  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith("oc://"))
    window?.setContentSize(1280, 800)
  })
})

test("relaunching the application keeps the projects and reopens Project Settings", async () => {
  // A relaunch starts the profile's backend a second time, which the suite's default budget does not cover.
  test.setTimeout(300_000)

  await closeApplication()
  await boot()

  await expect(projectRow("Alpha project")).toBeVisible({ timeout: 90_000 })
  await expect(projectRow("Beta project")).toBeVisible()

  await openProjectSettings("Alpha project")
  await expect(settings().getByRole("tab", { name: "Skills", exact: true })).toBeVisible()
})

test("no renderer reported a context-provider error", () => {
  const providerErrors = rendererErrors.filter((message) => /context must be used within a context provider/i.test(message))

  expect(providerErrors).toEqual([])
})
