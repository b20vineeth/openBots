import { expect, story } from "../../storybook/playwright/story"

const STORY = "app-current-session-surface--browser-conversation-dark"

story("keeps the live page card visible in the compact conversation", async ({ mount, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const root = await mount(STORY)
  const card = root.locator('[data-component="embedded-browser-card"]')
  const header = card.locator('[data-slot="embedded-browser-header"]')

  // A collapsed tool summary must not swallow the page its action opened.
  await expect(card).toBeVisible()
  await expect(header).toContainText("AI Control")
  await expect(card.locator('[data-slot="take-control-button"]')).toBeVisible()
  await expect(card.locator('[data-slot="embedded-browser-viewport"]')).toBeVisible()

  // The action itself stays one compact row above the card.
  await expect(root.locator('[data-component="context-tool-group-trigger"]')).toHaveCount(0)
})

story("keeps the approved message shapes in both themes", async ({ mount, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const dark = await mount(STORY)
  const timeline = dark.locator('[data-component="session-timeline"]')
  const column = (await timeline.boundingBox())!
  const long = dark.locator('[data-component="user-message"]').first()
  const short = dark.locator('[data-component="user-message"]').nth(1)
  const reply = dark.locator('[data-component="text-part"]').last()

  // Long prompts collapse; short ones never grow a control and stay content sized.
  await expect(long.locator('[data-slot="user-message-disclosure"]')).toHaveText("Show more")
  await expect(short.locator('[data-slot="user-message-disclosure"]')).toHaveCount(0)
  const shortBox = (await short.locator('[data-slot="user-message-text"]').boundingBox())!
  expect(shortBox.width).toBeLessThan(120)
  expect(shortBox.x + shortBox.width).toBeGreaterThan(column.x + column.width - 40)

  // Assistant text starts at the conversation's leading edge rather than under the user column.
  const replyBox = (await reply.boundingBox())!
  expect(replyBox.x).toBeLessThan(column.x + 40)
  expect(replyBox.width).toBeGreaterThan(column.width * 0.8)

  await long.locator('[data-slot="user-message-disclosure"]').click()
  await expect(long.locator('[data-slot="user-message-disclosure"]')).toHaveText("Show less")
  expect((await long.locator('[data-slot="user-message-clamp"]').boundingBox())!.height).toBeGreaterThan(150)

  // The same layout holds in light mode.
  const light = await mount("app-current-session-surface--browser-conversation-light")
  await expect(light.locator('[data-component="embedded-browser-card"]')).toBeVisible()
  await expect(light.locator('[data-component="user-message"]').first().locator('[data-slot="user-message-disclosure"]')).toHaveText(
    "Show more",
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})
