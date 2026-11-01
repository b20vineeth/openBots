import { expect, story } from "../../storybook/playwright/story"

const STORY = "app-current-session-surface--long-prompt-dark"

story("collapses a long prompt to four rendered lines and restores it complete", async ({ mount, page }) => {
  await page.setViewportSize({ width: 1280, height: 880 })
  const root = await mount(STORY)
  const long = root.locator('[data-component="user-message"]').first()
  const short = root.locator('[data-component="user-message"]').nth(1)
  const clamp = long.locator('[data-slot="user-message-clamp"]')
  const disclosure = long.locator('[data-slot="user-message-disclosure"]')
  const lineHeight = await clamp.evaluate((element) => parseFloat(getComputedStyle(element).lineHeight))
  const collapsed = (await clamp.boundingBox())!

  // The clamp ends on a line boundary, so no half line of the hidden prompt shows.
  expect(collapsed.height).toBe(lineHeight * 4)
  await expect(disclosure).toHaveText("Show more")
  await expect(disclosure).toHaveAttribute("aria-expanded", "false")
  // Only the box is bounded: the complete prompt stays in the document for copying and reverting.
  await expect(clamp).toContainText("boundary stopped the interaction.")

  // The rendered height decides, so a prompt that fits never grows the control.
  await expect(short.locator('[data-slot="user-message-disclosure"]')).toHaveCount(0)
  await expect(short).toContainText("Check the logs.")

  await disclosure.click()
  await expect(disclosure).toHaveText("Show less")
  await expect(disclosure).toHaveAttribute("aria-expanded", "true")
  await expect(clamp).toContainText("boundary stopped the interaction.")
  expect((await clamp.boundingBox())!.height).toBeGreaterThan(collapsed.height)

  await disclosure.click()
  await expect(disclosure).toHaveText("Show more")
  expect((await clamp.boundingBox())!.height).toBe(lineHeight * 4)
})

story("keeps the disclosure keyboard operable and re-measures on resize", async ({ mount, page }) => {
  await page.setViewportSize({ width: 1280, height: 880 })
  const root = await mount(STORY)
  const clamp = root.locator('[data-slot="user-message-clamp"]').first()
  const disclosure = root.locator('[data-slot="user-message-disclosure"]').first()

  await disclosure.focus()
  await expect(disclosure).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(disclosure).toHaveText("Show less")
  await page.keyboard.press(" ")

  await page.setViewportSize({ width: 900, height: 720 })
  const lineHeight = await clamp.evaluate((element) => parseFloat(getComputedStyle(element).lineHeight))
  expect((await clamp.boundingBox())!.height).toBe(lineHeight * 4)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})
