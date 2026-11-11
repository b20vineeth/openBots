import { expect, test, type Page } from "@playwright/test"
import { fileURLToPath } from "node:url"
import { mockWorkspace } from "../utils/workspace"

const DIRECTORY = "C:/OpenCode/SidebarNav"
const PROJECT_ID = "proj_nav_alpha"
const NOW = Date.now()

const projectV2 = {
  id: PROJECT_ID,
  name: "Navigation project",
  roots: [DIRECTORY],
  defaultRoot: DIRECTORY,
  isPinned: false,
  time: { created: NOW, updated: NOW, active: NOW },
}

const rail = (page: Page) => page.getByRole("navigation", { name: "Main navigation" })
const item = (page: Page, section: string) => rail(page).locator(`[data-nav-section="${section}"]`)

const snapshot = (page: Page, name: string) =>
  page.screenshot({
    path: fileURLToPath(new URL(`../../../../doc/sidebar-navigation-${name}.png`, import.meta.url)),
  })

async function boot(page: Page) {
  const workspace = await mockWorkspace(page, {
    name: "Navigation project",
    directory: DIRECTORY,
    project: { id: PROJECT_ID, directory: DIRECTORY, name: "Navigation project" },
    sessions: [],
    projectV2s: [projectV2],
  })
  await page.goto("/")
  await expect(rail(page)).toBeVisible()
  return workspace
}

test("the rail lists only implemented destinations, in order, above the anchored pair", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await boot(page)

  const sections = await rail(page)
    .locator("button[data-nav-section]")
    .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-nav-section")))
  expect(sections).toEqual(["home", "projects", "tasks", "extensions", "settings", "profile"])

  // No placeholder buttons: every icon has a screen behind it.
  await expect(rail(page).getByRole("button", { name: /not available/i })).toHaveCount(0)

  const box = (await rail(page).boundingBox())!
  expect(Math.round(box.width)).toBe(52)
  const home = (await item(page, "home").boundingBox())!
  expect(Math.round(home.width)).toBe(36)
  expect(Math.round(home.height)).toBe(36)
  const icon = (await item(page, "home").locator("svg").first().boundingBox())!
  expect(icon.width).toBeGreaterThanOrEqual(18)
  expect(icon.width).toBeLessThanOrEqual(20)

  // Settings and Profile stay pinned to the rail's bottom, below the destinations.
  const settings = (await item(page, "settings").boundingBox())!
  const profile = (await item(page, "profile").boundingBox())!
  expect(settings.y).toBeGreaterThan(home.y + 200)
  expect(profile.y).toBeGreaterThan(settings.y)

  await snapshot(page, "light")
})

test("every destination opens its screen and carries the active marker", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await boot(page)

  await item(page, "tasks").click()
  await expect(page).toHaveURL(/\/server\/[^/]+\/tasks$/)
  await expect(item(page, "tasks")).toHaveAttribute("aria-current", "page")
  await expect(item(page, "home")).not.toHaveAttribute("aria-current", "page")

  await item(page, "projects").click()
  await expect(page).toHaveURL(new RegExp(`/server/[^/]+/project/${PROJECT_ID}$`))
  await expect(item(page, "projects")).toHaveAttribute("aria-current", "page")

  await item(page, "extensions").click()
  await expect(page).toHaveURL(/\/settings\?tab=extensions$/)
  await expect(item(page, "extensions")).toHaveAttribute("aria-current", "page")
  await expect(item(page, "settings")).not.toHaveAttribute("aria-current", "page")

  await item(page, "settings").click()
  await expect(page.getByTestId("settings-screen")).toBeVisible()
  await expect(item(page, "settings")).toHaveAttribute("aria-current", "page")

  await item(page, "profile").click()
  await expect(page).toHaveURL(/\/settings\?tab=profile$/)
  await expect(item(page, "profile")).toHaveAttribute("aria-current", "page")

  await item(page, "home").click()
  await expect(page).toHaveURL(/\/$/)
  await expect(item(page, "home")).toHaveAttribute("aria-current", "page")
})

test("browser back and forward walk the rail's history", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await boot(page)

  await item(page, "tasks").click()
  await expect(page).toHaveURL(/\/tasks$/)
  await item(page, "home").click()
  await expect(page).toHaveURL(/\/$/)

  await page.goBack()
  await expect(page).toHaveURL(/\/tasks$/)
  await expect(item(page, "tasks")).toHaveAttribute("aria-current", "page")

  await page.goForward()
  await expect(page).toHaveURL(/\/$/)
  await expect(item(page, "home")).toHaveAttribute("aria-current", "page")
})

test("clicking the active icon adds no history entry and keeps the current screen", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await boot(page)

  const before = await page.evaluate(() => history.length)
  await item(page, "home").click()
  await item(page, "home").click()
  await item(page, "home").click()

  expect(await page.evaluate(() => history.length)).toBe(before)
  await expect(page).toHaveURL(/\/$/)

  await item(page, "settings").click()
  const opened = await page.evaluate(() => history.length)
  await item(page, "settings").click()
  expect(await page.evaluate(() => history.length)).toBe(opened)
})

test("tooltips name every icon and the keyboard walks the rail", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await boot(page)

  await item(page, "projects").hover()
  await expect(page.locator('[role="tooltip"]')).toHaveText("Projects")
  await item(page, "extensions").hover()
  await expect(page.locator('[role="tooltip"]')).toHaveText("Extensions")

  await item(page, "home").focus()
  await page.keyboard.press("ArrowDown")
  await expect(item(page, "projects")).toBeFocused()
  await page.keyboard.press("End")
  await expect(item(page, "profile")).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(item(page, "home")).toBeFocused()
  await page.keyboard.press("ArrowUp")
  await expect(item(page, "profile")).toBeFocused()

  // Enter activates the focused icon, exactly like a click.
  await page.keyboard.press("Home")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/$/)
})

test("the light rail separates inactive gray from the red active accent in a small window", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
  await boot(page)

  const inactive = await item(page, "projects").evaluate((element) => getComputedStyle(element).color)
  const activeBackground = await item(page, "home").evaluate((element) => getComputedStyle(element).backgroundColor)
  const activeText = await item(page, "home").evaluate((element) => getComputedStyle(element).color)
  expect(activeBackground).not.toBe("rgba(0, 0, 0, 0)")
  expect(activeText).not.toBe(inactive)

  await snapshot(page, "light-active")

  await page.setViewportSize({ width: 900, height: 560 })
  await expect(item(page, "profile")).toBeInViewport()
  await expect(item(page, "home")).toBeInViewport()
  const overflow = await rail(page).evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await snapshot(page, "narrow")
})

// Themes are chosen at startup, so the dark rail boots in a dark color scheme instead of switching mid-run.
test.describe("dark rail", () => {
  test.use({ colorScheme: "dark" })

  test("inactive icons use the dark neutral and the active accent stays visible", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await boot(page)

    const inactive = await item(page, "projects").evaluate((element) => getComputedStyle(element).color)
    const activeBackground = await item(page, "home").evaluate((element) => getComputedStyle(element).backgroundColor)
    expect(inactive).not.toBe("rgb(91, 98, 112)")
    expect(activeBackground).not.toBe("rgba(0, 0, 0, 0)")
    await snapshot(page, "dark")
  })
})
