import { expect, story } from "../../storybook/playwright/story"

const STORY = "app-current-session-surface--todo-plan-dark"

story("shows the plan as a compact checklist with the real statuses", async ({ mount, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const root = await mount(STORY)
  const card = root.locator('[data-component="session-todo"]')
  const header = card.locator('[data-slot="session-todo-header"]')

  await expect(card).toHaveCount(1)
  await expect(header).toContainText("To-Dos")
  await expect(header.locator('[data-slot="session-todo-progress-label"]')).toHaveText("2/7 completed")

  const items = card.locator('[data-slot="session-todo-item"]')
  await expect(items).toHaveCount(7)
  for (const status of ["completed", "in_progress", "pending", "failed", "blocked", "cancelled"])
    await expect(card.locator(`[data-slot="session-todo-item"][data-status="${status}"]`)).toHaveCount(
      status === "completed" ? 2 : 1,
    )

  // Failures and blockers stay legible instead of disappearing into the progress count.
  await expect(card.locator('[data-status="failed"] [data-slot="session-todo-marker"]')).toHaveAttribute(
    "aria-label",
    "Failed",
  )
  await expect(header.locator('[data-slot="session-todo-attention"]')).toBeVisible()

  // A plan never renders as an extra tool summary beside the checklist.
  await expect(root.locator('[data-component="context-tool-group-trigger"]')).toHaveCount(0)
})

story("collapses and expands the plan by pointer and keyboard", async ({ mount, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const root = await mount(STORY)
  const card = root.locator('[data-component="session-todo"]')
  const header = card.locator('[data-slot="session-todo-header"]')
  const list = card.locator('[data-slot="session-todo-list"]')

  await expect(header).toHaveAttribute("aria-expanded", "true")
  await expect(list).toBeVisible()

  await header.click()
  await expect(header).toHaveAttribute("aria-expanded", "false")
  await expect(list).toHaveCount(0)
  // The count stays visible while collapsed.
  await expect(header.locator('[data-slot="session-todo-progress-label"]')).toHaveText("2/7 completed")

  await header.focus()
  await page.keyboard.press("Enter")
  await expect(header).toHaveAttribute("aria-expanded", "true")
  await expect(list).toBeVisible()
})

story("keeps the checklist inside the conversation column in both themes", async ({ mount, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const dark = await mount(STORY)
  const darkCard = dark.locator('[data-component="session-todo"]')
  const timeline = (await dark.locator('[data-component="session-timeline"]').boundingBox())!
  const darkBox = (await darkCard.boundingBox())!

  expect(darkBox.x).toBeGreaterThanOrEqual(timeline.x)
  expect(darkBox.x + darkBox.width).toBeLessThanOrEqual(timeline.x + timeline.width + 1)

  const light = await mount("app-current-session-surface--todo-plan-light")
  const lightCard = light.locator('[data-component="session-todo"]')
  await expect(lightCard.locator('[data-slot="session-todo-progress-label"]')).toHaveText("2/7 completed")
  await expect(lightCard.locator('[data-slot="session-todo-item"]')).toHaveCount(7)

  // Both themes share the layout, and neither overflows horizontally.
  expect((await lightCard.boundingBox())!.width).toBeCloseTo(darkBox.width, 0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})
