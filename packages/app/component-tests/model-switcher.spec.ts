import { expect, story } from "../../storybook/playwright/story"

const popup = (page: import("@playwright/test").Page) => page.locator('[role="menu"]')
const providerRows = (page: import("@playwright/test").Page) =>
  popup(page).locator('[data-slot="model-switcher-providers"] [role="option"]')
const modelRows = (page: import("@playwright/test").Page) =>
  popup(page).locator('[data-slot="model-switcher-models"] [role="option"]')

story("the composer model selector is a two-column provider and model switcher", async ({ mount, page }) => {
  const root = await mount("app-dialog-model-selector--api-key")
  await root.getByRole("button", { name: "GPT-5.6 Sol" }).click()

  await expect(popup(page)).toBeVisible()

  // Left column: only the connected providers the catalog reports, each marked connected.
  await expect(providerRows(page)).toHaveCount(2)
  await expect(providerRows(page).nth(0)).toContainText("OpenAI")
  await expect(providerRows(page).nth(1)).toContainText("GitHub Copilot")
  await expect(providerRows(page).nth(0).locator('[data-slot="model-switcher-connected"]')).toBeVisible()
  await expect(providerRows(page).nth(0)).toHaveAttribute("aria-selected", "true")
  await expect(popup(page).locator('[data-slot="model-switcher-providers"] [data-slot="model-switcher-header"]')).toContainText(
    "AI Provider",
  )

  // Right column: only the selected provider's models.
  await expect(popup(page).locator('[data-slot="model-switcher-models"] [data-slot="model-switcher-header"]')).toContainText(
    "OpenAI",
  )
  await expect(modelRows(page)).toHaveCount(2)
  await expect(modelRows(page).nth(0)).toHaveAttribute("aria-selected", "true")
  await expect(popup(page)).not.toContainText("Claude Sonnet 4.5")

  await page.screenshot({ path: "component-tests/screenshots/model-switcher-openai.png" })

  // Switching provider replaces the model list in place and keeps the popup open.
  await providerRows(page).nth(1).click()
  await expect(popup(page)).toBeVisible()
  await expect(providerRows(page).nth(1)).toHaveAttribute("aria-selected", "true")
  await expect(modelRows(page)).toHaveCount(2)
  await expect(popup(page)).toContainText("Claude Sonnet 4.5")
  await expect(popup(page)).not.toContainText("GPT-5.6 Terra")

  // Selecting a model applies it to the composer and closes the popup.
  await modelRows(page).nth(0).click()
  await expect(popup(page)).toBeHidden()
  await expect(root.getByRole("button", { name: "Claude Sonnet 4.5" })).toBeVisible()
})

story("the switcher closes on Escape, the trigger, and an outside click", async ({ mount, page }) => {
  const root = await mount("app-dialog-model-selector--api-key")
  const trigger = root.getByRole("button", { name: "GPT-5.6 Sol" })

  await trigger.click()
  await expect(popup(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(popup(page)).toBeHidden()

  await trigger.click()
  await expect(popup(page)).toBeVisible()
  await trigger.click()
  await expect(popup(page)).toBeHidden()

  await trigger.click()
  await expect(popup(page)).toBeVisible()
  await page.mouse.click(4, 4)
  await expect(popup(page)).toBeHidden()
})

story("the provider and model columns are keyboard navigable", async ({ mount, page }) => {
  const root = await mount("app-dialog-model-selector--api-key")
  await root.getByRole("button", { name: "GPT-5.6 Sol" }).click()
  await expect(popup(page)).toBeVisible()

  await providerRows(page).nth(0).focus()
  await page.keyboard.press("ArrowDown")
  await expect(providerRows(page).nth(1)).toBeFocused()
  await page.keyboard.press("ArrowRight")
  await expect(modelRows(page).nth(0)).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(modelRows(page).nth(1)).toBeFocused()
  // Crossing back lands on the provider that owns the selected model, not on whichever row was last hovered.
  await page.keyboard.press("ArrowLeft")
  await expect(providerRows(page).nth(0)).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(popup(page)).toBeVisible()
  await expect(popup(page)).toContainText("GPT-5.6 Terra")
})

story("the switcher keeps its contrast in the dark theme", async ({ mount, page }) => {
  const root = await mount("app-dialog-model-selector--api-key", { globals: { theme: "dark" } })
  await root.getByRole("button", { name: "GPT-5.6 Sol" }).click()
  await expect(popup(page)).toBeVisible()

  const background = await providerRows(page)
    .nth(0)
    .evaluate((element) => getComputedStyle(element).backgroundColor)
  const rest = await providerRows(page)
    .nth(1)
    .evaluate((element) => getComputedStyle(element).backgroundColor)

  expect(background).not.toBe(rest)
  await page.screenshot({ path: "component-tests/screenshots/model-switcher-dark.png" })
})
