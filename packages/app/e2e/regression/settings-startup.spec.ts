import { expect, test } from "@playwright/test"
import { NO_PROVIDER } from "../utils/app"
import { mockWorkspace, openSettings } from "../utils/workspace"

test.use({ viewport: { width: 1280, height: 800 } })

const workspace = {
  name: "Fixture smoke",
  directory: "C:/Projects/fixture-smoke",
  provider: NO_PROVIDER,
  sessions: [],
} as const

// The harness must register a project in the inventory the project-first app actually reads.
test("the workspace fixture registers a project the sidebar can show", async ({ page }) => {
  const { projectID } = await mockWorkspace(page, workspace)
  await page.goto("/")

  const sidebar = page.getByRole("navigation", { name: "Projects" })
  await expect(sidebar).toBeVisible()
  await expect(sidebar.getByRole("button", { name: `Collapse project ${workspace.name}`, exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible()
  expect(projectID).toBe("proj_fixture_smoke")
})

test("Settings opens through the shared workspace fixture", async ({ page }) => {
  const { settings } = await openSettings(page, workspace)
  await expect(settings).toBeVisible()
  await expect(page).toHaveURL("/settings")
  await expect(settings.getByRole("tab", { name: "General", exact: true })).toBeVisible()
})

test("the fixture initializes again after a reload", async ({ page }) => {
  await openSettings(page, workspace)
  await page.reload()
  const settings = page.getByTestId("settings-screen")
  await expect(settings).toBeVisible()
  await expect(settings.getByRole("tab", { name: "General", exact: true })).toBeVisible()
})
