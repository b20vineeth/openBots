import { expect, test } from "@playwright/test"
import { openSettings } from "../utils/workspace"

const directory = "C:/Projects/provider-health"

const provider = (id: string, name: string) => ({ id, name, models: {} })

const names = ["alpha", "beta", "gamma", "delta", "epsilon"]

const statuses = ["available", "unavailable", "authentication_required", "configured", "unknown"] as const

const labels = {
  available: "Available",
  unavailable: "Unavailable",
  authentication_required: "Sign-in required",
  configured: "Configured",
  unknown: "Unknown",
}

test("provider health shows every state without gating settings navigation", async ({ page }) => {
  const checkedAt = Date.UTC(2026, 10, 11, 14, 30)
  const { settings } = await openSettings(page, {
    name: "Provider health",
    directory,
    provider: { all: names.map((name) => provider(name, name.toUpperCase())), connected: names, default: {} },
    providerHealth: names.map((providerID, index) => ({
      providerID,
      status: statuses[index],
      verified: statuses[index] === "available",
      message: `${providerID} health detail`,
      checkedAt,
    })),
    // The page must render while this read is still in flight.
    providerHealthDelay: 1_500,
    seed: { tabs: [] },
  })

  const providers = settings.getByRole("tab", { name: "Providers", exact: true })
  await providers.click()

  // Sections render before the delayed health answer arrives.
  await expect(settings.getByRole("heading", { name: "Popular providers" })).toBeVisible()
  const section = settings.locator('[data-component="connected-providers-section"]')
  await expect(section).toBeVisible()

  // Every health status is rendered with its label, checked time and detail tooltip.
  for (const status of statuses) {
    const entry = section.locator(`.settings-provider-health--${status}`).first()
    await expect(entry).toContainText(labels[status], { timeout: 20_000 })
    await expect(entry).toContainText("Checked")
    await expect(entry).toHaveAttribute("title", /health detail/)
  }

  // Health loading never blocks another settings page.
  await settings.getByRole("tab", { name: "Appearance", exact: true }).click()
  await expect(section).toBeHidden()
  await providers.click()
  await expect(section).toBeVisible()

  // Light and dark both keep the status text readable in place.
  await page.emulateMedia({ colorScheme: "dark" })
  await expect(section.locator(".settings-provider-health--available").first()).toContainText("Available")
  await page.emulateMedia({ colorScheme: "light" })
  await expect(section.locator(".settings-provider-health--unavailable").first()).toContainText("Unavailable")
})
