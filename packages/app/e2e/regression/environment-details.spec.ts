import { expect, test, type Page } from "@playwright/test"
import { fileURLToPath } from "node:url"
import { openSettings } from "../utils/workspace"

// The vault rows behind `/api/environment*`; the mock keeps them in memory for the page's lifetime.
const variables = [
  {
    id: "envv_seed_log",
    key: "LOG_LEVEL",
    type: "text",
    description: "Logging verbosity for local runs",
    scope: "global",
    profile: "default",
    value: "debug",
  },
  {
    id: "envv_seed_key",
    key: "STRIPE_SECRET_KEY",
    type: "api_key",
    description: "Billing test key",
    scope: "project",
    profile: "staging",
    integration: "stripe",
    value: null,
    plain: "sk_test_e2e_never_rendered",
  },
]

const screen = (page: Page) => page.getByTestId("settings-screen")
const rows = (page: Page) => screen(page).locator('[data-component="environment-row"]')
const card = (page: Page) => screen(page).locator(".settings-environments-details-card")

const snapshot = (page: Page, name: string) =>
  page.screenshot({
    path: fileURLToPath(new URL(`../../../../doc/environment-details-${name}.png`, import.meta.url)),
  })

async function openEnvironments(page: Page) {
  const opened = await openSettings(page, {
    name: "Environment details",
    provider: undefined,
    environment: variables,
  })
  await opened.settings.getByRole("tab", { name: /environments/i }).first().click()
  await expect(rows(page).first()).toBeVisible()
  return opened
}

test("a row opens its details in the settings route and Back returns to the list", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const { settings } = await openEnvironments(page)
  await snapshot(page, "list")

  // The description cell: a plain click on the row, away from its own controls.
  await rows(page).filter({ hasText: "LOG_LEVEL" }).locator("td").nth(3).click()

  await expect(card(page)).toBeVisible()
  await expect(settings.getByRole("heading", { name: "LOG_LEVEL" })).toBeVisible()
  await expect(card(page)).toContainText("Logging verbosity for local runs")
  await expect(card(page)).toContainText("Global")
  await expect(card(page)).toContainText("debug")
  // The selection lives in the route, not in local state.
  expect(new URL(page.url()).searchParams.get("tab")).toBe("environments")
  expect(new URL(page.url()).searchParams.get("variable")).toBe("envv_seed_log")
  await snapshot(page, "details")

  // The header and the footer both offer the way back.
  await settings.getByRole("button", { name: "Back to environments" }).first().click()
  await expect(rows(page)).toHaveCount(2)
  expect(new URL(page.url()).searchParams.get("variable")).toBeNull()

  // Keyboard opens the same screen, and Escape steps back to the list before leaving Settings.
  await rows(page).getByRole("button", { name: "View LOG_LEVEL" }).click()
  await expect(settings.getByRole("heading", { name: "LOG_LEVEL" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(rows(page)).toHaveCount(2)
  await expect(settings).toBeVisible()
})

test("a secret keeps its value masked on the details screen", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const { settings } = await openEnvironments(page)

  await rows(page).filter({ hasText: "STRIPE_SECRET_KEY" }).getByRole("button", { name: /^View / }).click()

  await expect(settings.getByRole("heading", { name: "STRIPE_SECRET_KEY" })).toBeVisible()
  await expect(card(page)).toContainText("Project")
  await expect(card(page)).toContainText("stripe")
  await expect(card(page)).toContainText("••••••••••••••••")
  await expect(page.locator("body")).not.toContainText("sk_test_e2e_never_rendered")
  expect(page.url()).not.toContain("sk_test_e2e_never_rendered")
  await snapshot(page, "secret")
})

test("creating a variable opens its details, and an edit survives a reload", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const { settings } = await openEnvironments(page)

  await settings.getByRole("button", { name: "Add Variable" }).click()
  const dialog = page.getByRole("dialog").last()
  await dialog.getByLabel("Variable Key", { exact: true }).fill("E2E_VARIABLE")
  // The value field's label is not tied to its input, so the key field is the first named one.
  await dialog.getByRole("textbox").nth(1).fill("created-value")
  await dialog.getByRole("button", { name: "Save Variable" }).click()

  await expect(settings.getByRole("heading", { name: "E2E_VARIABLE" })).toBeVisible()
  await expect(card(page)).toContainText("created-value")
  expect(new URL(page.url()).searchParams.get("variable")).toBe("envv_mock_1")

  await settings.getByRole("button", { name: "Edit E2E_VARIABLE" }).click()
  await dialog.getByLabel("Description", { exact: true }).fill("Created by the navigation test")
  await dialog.getByRole("button", { name: "Save Variable" }).click()
  await expect(card(page)).toContainText("Created by the navigation test")

  // The route carries the id, so reopening the app lands on the same entry.
  await page.reload()
  await expect(screen(page).getByRole("heading", { name: "E2E_VARIABLE" })).toBeVisible()
  await expect(card(page)).toContainText("Created by the navigation test")
})

test("an unknown id opens a not-found state instead of an empty screen", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openEnvironments(page)

  await page.goto("/settings?tab=environments&variable=envv_missing")

  await expect(screen(page).getByText("Environment variable not found")).toBeVisible()
  await snapshot(page, "not-found")

  await screen(page).getByRole("button", { name: "Back to environments" }).first().click()
  await expect(rows(page)).toHaveCount(2)
})

test("a failed read offers a retry that recovers", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const { settings } = await openEnvironments(page)

  const failing = { value: true }
  await page.route("**/api/environment/envv_seed_log", (route) =>
    failing.value
      ? route.fulfill({
          status: 500,
          headers: { "access-control-allow-origin": "*" },
          json: { _tag: "MockInternal", message: "The credential vault is unavailable" },
        })
      : route.fallback(),
  )

  await rows(page).filter({ hasText: "LOG_LEVEL" }).locator("td").nth(3).click()
  await expect(settings.getByText("Could not load this environment variable")).toBeVisible()
  await snapshot(page, "error")

  failing.value = false
  await settings.getByRole("button", { name: "Retry" }).click()
  await expect(card(page)).toBeVisible()
  await expect(settings.getByRole("heading", { name: "LOG_LEVEL" })).toBeVisible()
})

test("the details screen follows both themes and a narrow window", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
  const { settings } = await openEnvironments(page)
  await rows(page).filter({ hasText: "LOG_LEVEL" }).locator("td").nth(3).click()

  await expect(card(page)).toBeVisible()
  await snapshot(page, "light")
  const light = await card(page).evaluate((element) => getComputedStyle(element).backgroundColor)

  await page.emulateMedia({ colorScheme: "dark" })
  await page.waitForFunction(
    () => document.documentElement.classList.contains("dark") || document.documentElement.dataset.colorScheme === "dark",
  )
  await snapshot(page, "dark")
  const dark = await card(page).evaluate((element) => getComputedStyle(element).backgroundColor)
  expect(light).not.toBe(dark)

  await page.setViewportSize({ width: 720, height: 640 })
  await snapshot(page, "narrow")
  await expect(settings.getByRole("heading", { name: "LOG_LEVEL" })).toBeVisible()
  const overflow = await settings.evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)

  // The label and value stack instead of squeezing into two columns.
  const columns = await settings
    .locator(".settings-environments-detail")
    .first()
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length)
  expect(columns).toBe(1)
})
