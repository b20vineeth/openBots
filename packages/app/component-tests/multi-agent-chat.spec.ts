import { expect, story } from "../../storybook/playwright/story"

const shot = (page: import("@playwright/test").Page, name: string) =>
  page.screenshot({ path: `component-tests/screenshots/${name}.png`, fullPage: true })

/**
 * The card belongs to the chat, not to a screen of its own: it renders in the composer dock, so
 * expanding it never disturbs the transcript's scroll position.
 */
story("the card sits above the composer and leaves the transcript scrollable", async ({ mount, page }) => {
  const root = await mount("app-current-session-surface--agents-working", { globals: { theme: "dark" } })
  const dock = root.locator('[data-component="session-composer-dock"]')
  const card = dock.locator('[data-component="multi-agent-card"]')
  const scroll = root.locator('[data-slot="story-transcript"]')

  await expect(card).toBeVisible()
  await expect(dock.getByText("3 agents")).toBeVisible()
  // The card is inside the chat frame, above the prompt.
  await expect(card).toHaveCount(1)
  await expect(scroll.locator('[data-component="multi-agent-card"]')).toHaveCount(0)

  // Expanding the card does not move the transcript.
  const before = await scroll.evaluate((element) => element.scrollTop)
  await card.getByRole("button", { name: "Show agent details" }).click()
  await expect(root.locator('[data-slot="multi-agent-row"]')).toHaveCount(3)
  expect(await scroll.evaluate((element) => element.scrollTop)).toBe(before)

  // The transcript still scrolls under it.
  await scroll.evaluate((element) => {
    element.scrollTop = Math.round(element.scrollHeight / 2)
  })
  const middle = await scroll.evaluate((element) => element.scrollTop)
  expect(middle).toBeGreaterThan(0)
  await scroll.hover()
  await page.mouse.wheel(0, -200)
  await expect.poll(async () => scroll.evaluate((element) => element.scrollTop)).toBeLessThan(middle)

  await shot(page, "multi-agent-in-chat-dark")
})

/** A child agent's approval reaches the parent conversation already named after the agent. */
story("an approval from a child agent names the agent in the parent chat", async ({ mount }) => {
  const root = await mount("app-current-session-surface--agents-waiting-for-approval", {
    globals: { theme: "dark" },
  })

  const dock = root.locator('[data-component="session-composer-dock"]')
  await expect(dock.getByText("Requested by Build for Run the authentication suite")).toBeVisible()

  // The card marks the same agent as held while the other one keeps working.
  await dock.locator('[data-component="multi-agent-card"]').getByRole("button", { name: "Show agent details" }).click()
  await expect(dock.locator('[data-slot="multi-agent-row"]').first()).toHaveAttribute("data-state", "running")
  await expect(dock.locator('[data-slot="multi-agent-row"]').first()).toContainText("Waiting on a permission prompt")
})
