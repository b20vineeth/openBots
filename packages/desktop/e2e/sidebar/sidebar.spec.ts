import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync, mkdirSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

/**
 * Real Electron coverage for the project-first sidebar. The isolated profile starts with no
 * projects, so the empty state, project creation, Profile navigation and screenshots all exercise
 * the shipped renderer against a real backend rather than a mocked page.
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
const artifacts = path.join(import.meta.dirname, "artifacts")

let app: ElectronApplication | undefined
let page!: Page

async function applicationWindow() {
  return app?.windows().find((window) => window.url().startsWith("oc://"))
}

async function launch() {
  app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [main, ...backendArgs],
    env: backendEnv,
    timeout: 60_000,
  })

  await expect.poll(applicationWindow, { timeout: 60_000 }).toBeTruthy()
  page = (await applicationWindow())!
  await page.bringToFront()
  await expect(page.locator('[data-component="projects-sidebar"]')).toBeVisible({ timeout: 60_000 })
}

let backendArgs: string[] = []
let backendEnv: NodeJS.ProcessEnv = process.env

test("empty and populated sidebar states in Electron", async () => {
  const backend = createIsolatedBackend(cliDev)
  try {
    await backend.prepare()
    backendArgs = backend.args
    backendEnv = backend.env
    await launch()

    const sidebar = page.locator('[data-component="projects-sidebar"]')
    await expect(sidebar.getByRole("heading", { name: "No projects yet", exact: true })).toBeVisible()
    await expect(sidebar.getByRole("button", { name: "New Project", exact: true })).toBeVisible()
    await expect(sidebar.getByRole("button", { name: "Open Folder", exact: true })).toBeVisible()
    await expect(sidebar.getByRole("button", { name: "New chat", exact: true })).toHaveCount(0)
    await expect(sidebar.getByText("Pinned", { exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Profile", exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible()

    mkdirSync(artifacts, { recursive: true })
    await page.screenshot({ path: path.join(artifacts, "sidebar-empty-light.png") })

    await page.emulateMedia({ colorScheme: "dark" })
    await page.screenshot({ path: path.join(artifacts, "sidebar-empty-dark.png") })
    await page.emulateMedia({ colorScheme: "light" })

    // The empty sidebar offers the project dialog directly.
    await sidebar.getByRole("button", { name: "New Project", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Create Project", exact: true })
    await expect(dialog).toBeVisible()
    await page.getByLabel("Project name").fill("Sidebar QA")
    await dialog.getByRole("button", { name: "Create Project", exact: true }).click()
    await expect(dialog).toBeHidden()

    const projects = page.getByRole("navigation", { name: "Projects" })
    await expect(projects.getByRole("button", { name: /^(Expand|Collapse) project Sidebar QA$/ })).toBeVisible()
    await expect(sidebar.locator('[data-slot="sidebar-create-project"]')).toBeVisible()
    await expect(sidebar.getByRole("button", { name: "New chat", exact: true })).toHaveCount(0)
    await expect(sidebar.getByRole("heading", { name: "No projects yet", exact: true })).toHaveCount(0)
    await page.screenshot({ path: path.join(artifacts, "sidebar-populated-light.png") })

    await page.getByRole("button", { name: "Profile", exact: true }).click()
    await expect(page.getByText("Manage how OpenBots addresses you.", { exact: true })).toBeVisible()
    await page.screenshot({ path: path.join(artifacts, "sidebar-profile.png") })

    await page.getByRole("button", { name: "Back to app", exact: true }).click()
    await expect(sidebar).toBeVisible()
    await page.getByRole("button", { name: "Settings", exact: true }).click()
    await expect(page.locator(".settings-screen")).toBeVisible()
    await page.getByRole("button", { name: "Back to app", exact: true }).click()
    await expect(sidebar).toBeVisible()

    const createProject = async (name: string) => {
      await sidebar.locator('[data-slot="sidebar-create-project"]').click()
      const dialog = page.getByRole("dialog", { name: "Create Project", exact: true })
      await expect(dialog).toBeVisible()
      await page.getByLabel("Project name").fill(name)
      await dialog.getByRole("button", { name: "Create Project", exact: true }).click()
      await expect(dialog).toBeHidden()
    }

    await createProject("Sidebar QA Two")
    await expect(projects.getByRole("button", { name: /project Sidebar QA Two$/ })).toBeVisible()
    await projects.getByRole("button", { name: "New chat in Sidebar QA", exact: true }).click()
    await expect(page.locator('[data-component="composer-editor"]')).toBeVisible()
    await projects.getByRole("button", { name: "New chat in Sidebar QA Two", exact: true }).click()
    await expect(page.locator('[data-component="composer-editor"]')).toBeVisible()

    const openedFolder = mkdtempSync(path.join(tmpdir(), "openbots-opened-folder-"))
    const openedName = path.basename(openedFolder)
    await app.evaluate(({ dialog }, directory) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
    }, openedFolder)
    // The header now opens the folder picker only through the project dialog's empty state, so the
    // populated sidebar creates the third project through its header button.
    await createProject(openedName)
    await expect(projects.getByRole("button", { name: `Collapse project ${openedName}`, exact: true })).toBeVisible()

    const rows = page.locator("[data-project-row]")
    await expect.poll(() => rows.count()).toBe(3)
    while ((await rows.count()) > 0) {
      const count = await rows.count()
      await rows.first().click({ button: "right" })
      // The sidebar refreshes on an interval and rebuilds its rows, so claim the menu action before
      // that refresh detaches the menu item.
      await page.getByRole("menuitem", { name: "Remove Project", exact: true }).click({ force: true })
      const remove = page.getByRole("dialog", { name: "Remove Project", exact: true })
      await expect(remove).toBeVisible()
      await remove.getByRole("button", { name: "Remove Project", exact: true }).click()
      await expect(remove).toBeHidden()
      await expect(rows).toHaveCount(count - 1)
    }
    await expect(sidebar.getByRole("heading", { name: "No projects yet", exact: true })).toBeVisible()
    await expect(sidebar.getByRole("button", { name: "New chat", exact: true })).toHaveCount(0)

    await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => undefined)
    app = undefined
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    await launch()
    await expect(page.locator('[data-component="projects-sidebar"]').getByRole("heading", { name: "No projects yet", exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Profile", exact: true })).toBeVisible()
  } finally {
    await backend.dispose(app)
  }
})
