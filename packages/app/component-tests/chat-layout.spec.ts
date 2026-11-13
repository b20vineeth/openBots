import { expect, story } from "../../storybook/playwright/story"

/**
 * The conversation column and the composer must agree: the dock may not be wider than the column its
 * messages live in, and the primary action keeps the brand colour.
 */
story("keeps the composer inside the conversation column", async ({ mount }) => {
  const page = (await mount("app-current-session-surface--implement-and-verify-light")).page()
  const composer = page.locator('[data-component="composer"]')
  const column = page.locator('[data-slot="story-transcript"] > *').first()

  await expect(composer).toBeVisible()

  const box = async (locator: ReturnType<typeof page.locator>) => {
    const bounds = await locator.boundingBox()

    if (!bounds) throw new Error("expected a laid-out element")

    return bounds
  }

  const dock = await box(composer)
  const transcript = await box(column)

  expect(dock.width).toBeLessThanOrEqual(transcript.width + 1)
  // Both sit on the same column, so their centres agree within a scrollbar's width.
  expect(Math.abs(dock.x + dock.width / 2 - (transcript.x + transcript.width / 2))).toBeLessThanOrEqual(8)
})

story("gives the send action the brand colour", async ({ mount }) => {
  const page = (await mount("app-current-session-surface--implement-and-verify-light")).page()
  const send = page.locator('[data-action="composer-submit"]')

  await expect(send).toBeVisible()
  await expect(send).toHaveCSS("background-color", "rgb(220, 38, 38)")
})
