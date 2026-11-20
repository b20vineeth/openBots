import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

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

let app: ElectronApplication | undefined
let page!: Page
let backend!: ReturnType<typeof createIsolatedBackend>
/** Every renderer error, so a broken context provider fails the suite instead of logging quietly. */
const rendererErrors: string[] = []

const settings = () => page.getByTestId("settings-screen")
const projects = () => page.getByRole("navigation", { name: "Projects" })
/** The sidebar row of one project, whatever its expanded state is. */
const projectRow = (name: string) => projects().locator("[data-project-row]").filter({ hasText: name })
const settingsEntry = () => page.getByRole("menuitem", { name: "Project Settings", exact: true })

async function applicationWindow() {
  return app?.windows().find((window) => window.url().startsWith("oc://"))
}

/** Launches the application in the current profile and waits until its own shell is on screen. */
async function launch() {
  // Every development build shares the dev channel's Chromium profile, and a second instance exits before
  // its window exists. This run gets a profile of its own so it never depends on, or fights, another one.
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

  await expect.poll(applicationWindow, { timeout: 60_000 }).toBeTruthy()
  page = (await applicationWindow())!
  app!.on("window", collect)
  app!.windows().forEach(collect)
  await page.bringToFront()
}

/**
 * Closes the application with a bounded wait, then stops only the backend this profile registered.
 * The owned PID is captured from the throwaway registration before shutdown, so a clean quit that
 * removes the file still leaves a provable process to clean up.
 */
async function closeApplication() {
  const current = app

  app = undefined
  if (!current) return
  await backend.close(current)
}

/**
 * Boots the application and waits for its shell. A free port is released before the application's own
 * backend binds it, so an attempt can lose the race to a backend that is still exiting; each attempt gets
 * a port of its own instead of failing the run.
 */
async function boot() {
  await expect(async () => {
    await closeApplication()
    await backend.prepare()
    await launch()
    await expect(page.locator('[data-slot="sidebar-rail"]')).toBeVisible({ timeout: 30_000 })
    // The Projects navigation only exists once a project does; the panel is what every profile mounts.
  await expect(page.locator('[data-slot="sidebar-panel"]')).toBeVisible({ timeout: 30_000 })
    await backend.capture()
  }).toPass({ timeout: 240_000 })
}

/** Creates a project from the sidebar's own create control, which is the only path a user has. */
async function createProject(name: string) {
    await expect(async () => {
      const empty = page.getByRole("button", { name: "New Project", exact: true })
      if (await empty.isVisible().catch(() => false)) await empty.click()
      else await page.locator('[data-slot="sidebar-create-project"]').click({ timeout: 2_000 })
      await expect(page.getByRole("dialog", { name: "Create Project" })).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 60_000 })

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

/** Leaves settings the way the shell does: through the application rail, never a back control. */
async function backToChat() {
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Home", exact: true })
    .click()
  await expect(settings()).toBeHidden()
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  backend = createIsolatedBackend(cliDev)
  await boot()
})

test.afterAll(async () => {
  if (backend) await backend.dispose(app)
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

  // The project screen has no back control and no gap above its first navigation item.
  await expect(settings().locator(".settings-nav > .settings-back")).toHaveCount(0)
  await expect(settings().getByRole("button", { name: "Back to chat", exact: true })).toHaveCount(0)
  await expect(settings().locator('.settings-nav-groups [data-slot="tabs-v2-trigger"]').first()).toContainText(
    "General",
  )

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
  await backToChat()
  await expect(projects()).toBeVisible()
})

test("each project opens its own settings instead of another project's", async () => {
  await createProject("Beta project")

  await openProjectSettings("Alpha project")
  await settings().getByRole("tab", { name: "Skills", exact: true }).click()
  await backToChat()

  await openProjectSettings("Beta project")
  await expect(settings().getByRole("tab", { name: "General", exact: true })).toHaveAttribute("aria-selected", "true")
})

test("Project Settings stays reachable in a compact window", async () => {
  // The compact window is measured on the chat surface, whose sidebar carries the project rows.
  await backToChat()

  await app!.evaluate(({ BrowserWindow }) => {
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

  await backToChat()

  await app!.evaluate(({ BrowserWindow }) => {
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
