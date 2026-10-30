import type { Page } from "@playwright/test"
import { expect, story } from "../../storybook/playwright/story"

// The UI dialog portals to document.body, outside the Storybook story root.
const dialog = (page: Page) => page.locator(".model-dialog")

const container = (page: Page) => page.locator(".model-dialog-container")

const rows = (page: Page) => dialog(page).locator('[data-slot="model-dialog-row"]')

const searchBox = (page: Page) => dialog(page).locator('[data-slot="model-dialog-search"]')

const search = (page: Page) => dialog(page).getByRole("searchbox")

story("keeps the account search compact and the header fixed while the list scrolls", async ({ mount, page }) => {
  await mount("app-dialogs-model-selection--account", { globals: { theme: "light" } })

  const header = dialog(page).locator('[data-slot="dialog-header"]')
  const results = dialog(page).locator(".model-dialog-results")

  await expect(search(page)).toBeVisible()
  await expect(dialog(page).getByText("OpenAI models")).toBeVisible()
  await expect(dialog(page).getByRole("group", { name: "Filter by capability" })).toBeVisible()

  const bounds = await container(page).boundingBox()
  const searchBounds = await searchBox(page).boundingBox()
  expect(bounds).not.toBeNull()
  expect(searchBounds).not.toBeNull()

  if (!bounds || !searchBounds) return

  expect(bounds.width).toBeGreaterThanOrEqual(620)
  expect(bounds.width).toBeLessThanOrEqual(680)
  expect(bounds.height).toBeLessThanOrEqual((page.viewportSize()?.height ?? 0) * 0.8 + 1)
  expect(searchBounds.height).toBeLessThanOrEqual(40)

  const beforeHeader = await header.boundingBox()
  const beforeSearch = await searchBox(page).boundingBox()
  await results.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await expect.poll(() => results.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  expect(await header.boundingBox()).toEqual(beforeHeader)
  expect(await searchBox(page).boundingBox()).toEqual(beforeSearch)
})

story("searches names and identifiers and applies capability filters", async ({ mount, page }) => {
  await mount("app-dialogs-model-selection--account")
  const input = search(page)

  await expect(input).toBeVisible()
  await expect(rows(page)).toHaveCount(8)

  await input.fill("terra")
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page).first()).toContainText("GPT-5.6 Terra")

  await input.fill("O4-MINI")
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page).first()).toContainText("o4-mini")

  await input.fill("")
  await dialog(page).getByRole("button", { name: "Vision" }).click()
  await expect(dialog(page).getByRole("button", { name: "Vision" })).toHaveAttribute("aria-pressed", "true")
  await expect(rows(page)).toHaveCount(6)

  await input.fill("nano")
  await expect(dialog(page).getByRole("status")).toHaveText("No models match this search and filter")

  await input.fill("")
  const selectedRow = dialog(page).locator('[data-slot="model-dialog-row"][aria-pressed="true"]')
  const before = await selectedRow.getAttribute("data-option-key")
  await input.focus()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expect(selectedRow).toHaveCount(1)
  expect(await selectedRow.getAttribute("data-option-key")).not.toBe(before)
})

story("keeps the Codex CLI search single-line and reports per-model availability", async ({ mount, page }) => {
  await mount("app-dialogs-model-selection--cli", { globals: { theme: "dark" } })
  const input = search(page)

  await expect(dialog(page).getByText("OpenAI Codex CLI models")).toBeVisible()
  await expect(dialog(page).getByText("CLI", { exact: true })).toBeVisible()
  await expect(dialog(page).getByText("Catalog 2026-10")).toBeVisible()
  await expect(dialog(page).getByText("Verified by provider")).toHaveCount(2)
  await expect(dialog(page).getByText("Availability varies by model")).toBeVisible()
  await expect(dialog(page).getByText(/CLI execution is not connected to chat/)).toBeVisible()

  expect(await input.evaluate((element) => element.tagName)).toBe("INPUT")
  expect(await input.getAttribute("type")).toBe("search")
  const searchBounds = await searchBox(page).boundingBox()
  expect(searchBounds).not.toBeNull()

  if (!searchBounds) return

  expect(searchBounds.height).toBeLessThanOrEqual(40)

  await dialog(page).getByRole("button", { name: "Reasoning" }).click()
  await expect(rows(page)).toHaveCount(3)
  await input.fill("max")
  await expect(rows(page)).toHaveCount(1)

  const selected = rows(page).first()
  await selected.click()
  await expect(selected).toHaveAttribute("aria-pressed", "true")
  await expect(selected).toContainText("Selected")
})

story("exposes empty, error, loading, and local states accessibly", async ({ mount, page }) => {
  await mount("app-dialogs-model-selection--empty")
  await expect(dialog(page).getByRole("status")).toHaveText("No models are listed for this provider")

  await mount("app-dialogs-model-selection--error")
  await expect(dialog(page).getByRole("alert")).toContainText("Could not refresh this provider's model catalog")

  await mount("app-dialogs-model-selection--loading")
  await expect(dialog(page).getByRole("status")).toContainText("Loading")
  await expect(search(page)).toBeDisabled()

  await mount("app-dialogs-model-selection--local")
  await expect(dialog(page).getByText("Local", { exact: true })).toBeVisible()
  await expect(dialog(page).getByText("Capabilities not reported")).toBeVisible()
  await expect(dialog(page).getByText("33K context")).toBeVisible()
})

story("keeps both themes distinct and fits small windows", async ({ mount, page }) => {
  const colors = async (theme: "light" | "dark") => {
    await mount("app-dialogs-model-selection--account", { globals: { theme } })

    return rows(page)
      .first()
      .evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color])
  }

  const light = await colors("light")
  const dark = await colors("dark")
  expect(light[0]).not.toBe(dark[0])
  expect(light[1]).not.toBe(dark[1])

  await page.setViewportSize({ width: 600, height: 520 })
  const small = await container(page).boundingBox()
  expect(small).not.toBeNull()

  if (!small) return

  expect(small.width).toBeLessThanOrEqual(600)
  expect(small.height).toBeLessThanOrEqual(520)
  expect((await searchBox(page).boundingBox())!.height).toBeLessThanOrEqual(40)

  await page.keyboard.press("Escape")
  await expect(container(page)).toHaveCount(0)
})
