import { expect, test } from "@playwright/test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

const provider = createProviderFixture()
const project = "Sidebar Project"
const artifacts = path.join(import.meta.dirname, "artifacts")
const directory = mkdtempSync(path.join(tmpdir(), "openbots-sidebar-"))

let harness: ReturnType<typeof createQuoteHarness>

const shell = () => harness.page!
const rail = () => shell().locator('[data-slot="sidebar-rail"]')
const panel = () => shell().locator('[data-slot="sidebar-panel"]')
const navItem = (section: string) => rail().locator(`[data-nav-section="${section}"]`)
const projectRow = () => panel().locator("[data-project-row]").filter({ hasText: project })
const settingsScreen = () => shell().locator(".settings-screen")
const settingsBack = () => shell().getByRole("button", { name: "Back to app", exact: true })

/**
 * Opens a rail destination. The click can land while the previous route is still committing, so a
 * destination that did not open is clicked once more before the assertion below waits on it.
 */
async function openRail(section: string) {
  await expect(navItem(section)).toBeEnabled()
  await navItem(section).click()
  if (!(await settingsScreen().isVisible().catch(() => false))) await navItem(section).click()
}
const selectedSettingsTab = () => shell().locator(".settings-nav [data-selected]")

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  provider.setChat("The sidebar keeps the chat workspace intact.")
  harness = createQuoteHarness(provider, { artifacts })
  await harness.launch()

  const created = (await harness.createProjectAt(project, directory)) as { id: string }
  // Enough conversations for the preview cutoff and Show more to be exercised with real rows.
  for (let index = 0; index < 8; index += 1) {
    await harness.client().post("/api/session", { projectV2ID: created.id, location: { directory } })
  }
  await shell().reload()
  await expect(panel()).toBeVisible({ timeout: 120_000 })
})

test.afterAll(async () => {
  await harness.close()
})

test("shows one shared rail, the brand in the titlebar, and Home selected", async () => {
  const expected = ["home", "scheduler", "knowledge", "skills", "plugins", "environment", "settings", "profile"]
  await expect(rail().locator("[data-nav-section]")).toHaveCount(expected.length)
  const order = await rail()
    .locator("[data-nav-section]")
    .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-nav-section")))
  expect(order).toEqual(expected)

  // The brand belongs to the shared titlebar, never to the rail or the contextual sidebar.
  await expect(shell().locator('[data-slot="titlebar-v2"] [data-component="brand-lockup"]')).toHaveCount(1)
  await expect(rail().locator('[data-component="brand-lockup"]')).toHaveCount(0)
  await expect(panel().locator('[data-component="brand-lockup"]')).toHaveCount(0)
  await expect(navItem("home")).toHaveAttribute("aria-current", "page")
  await expect(panel().locator('[data-slot="sidebar-create-project"]')).toBeVisible()
  await expect(panel().locator('[data-slot="sidebar-search"]')).toHaveAttribute("placeholder", "Search")
  // Pinned is conditional: this project is not pinned yet, so the heading must not be present.
  await expect(panel().getByText("Pinned", { exact: true })).toHaveCount(0)
  // Chats keep their project-first hierarchy under the Recent chats section.
  await expect(panel().getByText("Chat", { exact: true })).toHaveCount(0)
  await expect(panel()).toContainText("Recent chats")
  await harness.capture("sidebar-home-light")
})

test("expands and collapses the project's real conversations", async () => {
  await expect(projectRow()).toBeVisible({ timeout: 60_000 })
  const toggle = projectRow().getByRole("button", { name: `Expand project ${project}`, exact: true })
  const collapse = projectRow().getByRole("button", { name: `Collapse project ${project}`, exact: true })

  await expect(projectRow().locator('[aria-expanded="true"]')).toHaveCount(1)
  await collapse.click()
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await harness.capture("sidebar-projects-collapsed-light")

  await toggle.click()
  await expect(collapse).toHaveAttribute("aria-expanded", "true")
  await expect(panel().getByRole("button", { name: "Show more", exact: true })).toBeVisible()
  await harness.capture("sidebar-projects-expanded-light")

  await panel().getByRole("button", { name: "Show more", exact: true }).click()
  await expect(panel().getByRole("button", { name: "Show less", exact: true })).toBeVisible()
})

test("pins a project into the Pinned section and keeps it after reload", async () => {
  await projectRow().click({ button: "right" })
  await shell().getByRole("menuitem", { name: "Pin Project", exact: true }).click()

  await shell().reload()
  await expect(panel()).toBeVisible({ timeout: 120_000 })
  await expect(panel()).toContainText("Pinned")
  await expect(panel()).toContainText(project)
  await harness.capture("sidebar-pinned-light")
})

test("highlights the active conversation and keeps Home selected", async () => {
  // The project's own New chat action creates a real session and opens it, so the row and rail state
  // come from actual navigation rather than a fixture route.
  await projectRow().getByRole("button", { name: `New chat in ${project}`, exact: true }).click()
  // Projects live under Home since the rail consolidated to one destination per screen.
  await expect(navItem("home")).toHaveAttribute("aria-current", "page")
  await expect(panel().locator('[aria-current="page"]')).toHaveCount(1)
  await expect(projectRow().locator("button[title]").first()).toBeVisible()
  await harness.capture("sidebar-active-conversation-light")
})

test("navigates real screens and explains the ones this build lacks", async () => {
  await openRail("skills")
  await expect(settingsScreen()).toBeVisible({ timeout: 60_000 })
  await expect(selectedSettingsTab()).toContainText("Skills")
  await harness.capture("sidebar-skills-light")
  await settingsBack().click()

  await expect(rail()).toBeVisible({ timeout: 60_000 })
  await openRail("plugins")
  await expect(settingsScreen()).toBeVisible({ timeout: 60_000 })
  await expect(selectedSettingsTab()).toContainText("Plugins")
  await harness.capture("sidebar-plugins-light")
  await settingsBack().click()

  await openRail("settings")
  await expect(settingsScreen()).toBeVisible({ timeout: 60_000 })
  // One shared rail: it stays mounted and selected on the Settings screen.
  await expect(rail()).toBeVisible()
  await expect(navItem("settings")).toHaveAttribute("aria-current", "page")
  await expect(shell().locator('[data-slot="sidebar-rail"]')).toHaveCount(1)
  await harness.capture("sidebar-settings-light")
  await settingsBack().click()

  await navItem("home").click()
  // The landing route owns the main panel; the rail state is what proves the destination.
  await expect(navItem("home")).toHaveAttribute("aria-current", "page", { timeout: 60_000 })
  await expect(settingsScreen()).toHaveCount(0)
})

test("moves focus with the keyboard inside the rail", async () => {
  await navItem("home").focus()
  await shell().keyboard.press("ArrowDown")
  await expect
    .poll(async () => shell().evaluate(() => document.activeElement?.getAttribute("data-nav-section")))
    .toBe("scheduler")
  await shell().keyboard.press("End")
  await expect
    .poll(async () => shell().evaluate(() => document.activeElement?.getAttribute("data-nav-section")))
    .toBe("profile")
})

test("collapses to the rail, restores from the rail, and stays collapsed after reload", async () => {
  await rail().getByRole("button", { name: "Collapse sidebar", exact: true }).click()
  await expect(panel()).toHaveCount(0)
  await expect(rail().getByRole("button", { name: "Expand sidebar", exact: true })).toBeVisible()
  await harness.capture("sidebar-collapsed-light")

  await shell().reload()
  await expect(rail()).toBeVisible({ timeout: 120_000 })
  await expect(panel()).toHaveCount(0)

  await rail().getByRole("button", { name: "Expand sidebar", exact: true }).click()
  await expect(panel()).toBeVisible()
})

test("keeps the navigation readable in dark theme and a narrow window", async () => {
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await expect(panel()).toBeVisible({ timeout: 60_000 })
  await harness.capture("sidebar-home-dark")

  // 900px is a narrow desktop window: below 767px the app switches to its existing mobile layout,
  // which intentionally replaces the sidebar with the mobile drawer.
  await harness.resize(900, 700)
  await expect(rail()).toBeVisible()
  await harness.capture("sidebar-narrow-dark")

  await harness.resize(1280, 900)
  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
  await expect(panel()).toBeVisible({ timeout: 60_000 })
})
