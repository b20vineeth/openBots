import { expect, story } from "../../storybook/playwright/story"

story.describe("touch timeline", () => {
  story.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  story("keeps message actions and metadata visible without hover", async ({ mount, page }) => {
    const timeline = await mount("current-session-timeline-rows--conversation", { args: { scenario: "interruption" } })
    expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true)

    const userActions = timeline.locator('[data-slot="user-message-copy-wrapper"]')
    await expect(userActions).toHaveCount(1)
    await expect(userActions).toHaveCSS("opacity", "1")
    await expect(userActions).toHaveCSS("pointer-events", "auto")
    await expect(userActions.getByRole("button", { name: "Copy message", exact: true })).toBeVisible()

    // A reply's actions live in the floating toolbar, which a touch screen must see without hovering.
    const replyActions = timeline.locator('[data-component="conversation-message-actions"]').first()
    await expect(replyActions).toHaveCSS("opacity", "1")
    await expect(replyActions).toHaveCSS("visibility", "visible")
    await expect(
      replyActions.getByRole("button", { name: "Copy message as Markdown", exact: true }),
    ).toBeVisible()

    // Agent and model are omitted on mobile, leaving only the time and duration.
    await expect(timeline.locator('[data-slot="user-message-meta"]')).toHaveCount(0)
    await expect(timeline.locator('[data-slot="user-message-meta-tail"]')).not.toBeEmpty()
  })

  story("keeps shell copy visible without hover", async ({ mount }) => {
    const timeline = await mount("current-session-terminal-work--expanded-shell")
    const copy = timeline.locator('[data-slot="bash-copy"]')
    await expect(copy).toHaveCount(1)
    await expect(copy).toHaveCSS("opacity", "1")
    await expect(copy).toHaveCSS("pointer-events", "auto")
  })

  story("keeps error copy visible without hover", async ({ mount, page }) => {
    const errors = await mount("components-tool-error-card--all")
    const patch = errors.locator('[data-kind="tool-error-card"]').filter({ hasText: "Patch" })
    await patch.getByRole("button", { name: /Patch.*Verification failed/ }).tap()
    await page.touchscreen.tap(385, 800)
    const copy = patch.locator('[data-slot="tool-error-card-copy"]')
    await expect(copy).toHaveCSS("opacity", "1")
    await expect(copy).toHaveCSS("pointer-events", "auto")
  })

  story("keeps fenced code copy visible without hover", async ({ mount }) => {
    const markdown = await mount("components-markdown--complete-response")
    const code = markdown.locator('[data-component="markdown-code"]').filter({ hasText: "export const value = 42" })
    await expect(code).toHaveCount(1)
    await expect(code.locator('[data-slot="markdown-copy-button"]')).toHaveCSS("opacity", "1")
  })
})

story("desktop message actions still appear on hover and keyboard focus", async ({ mount, page }) => {
  const timeline = await mount("current-session-timeline-rows--conversation", { args: { scenario: "interruption" } })
  expect(await page.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(true)

  const userActions = timeline.locator('[data-slot="user-message-copy-wrapper"]')
  await expect(userActions).toHaveCount(1)
  await expect(userActions).toHaveCSS("opacity", "0")
  await expect(userActions).toHaveCSS("pointer-events", "none")
  await userActions.locator("..").hover()
  await expect(userActions).toHaveCSS("opacity", "1")
  await expect(userActions).toHaveCSS("pointer-events", "auto")
  await page.mouse.move(0, 0)
  await expect(userActions).toHaveCSS("opacity", "0")
  await userActions.getByRole("button", { name: "Copy message", exact: true }).focus()
  await expect(userActions).toHaveCSS("opacity", "1")
  await expect(userActions).toHaveCSS("pointer-events", "auto")

  // A reply's actions are the floating toolbar, revealed by hovering its message. The focused copy button above
  // keeps the prompt's own toolbar open, so move focus away and read the reply's toolbar, which is the last one.
  await page.getByRole("button", { name: "Reset", exact: true }).focus()
  const replyActions = timeline.locator('[data-component="conversation-message-actions"]').last()
  await expect(replyActions).toHaveCSS("opacity", "0")
  await expect(replyActions).toHaveCSS("visibility", "hidden")
  await replyActions.locator("xpath=ancestor::*[@data-message-id][1]").hover()
  await expect(replyActions).toHaveCSS("opacity", "1")
  await expect(replyActions).toHaveCSS("visibility", "visible")
  await page.mouse.move(0, 0)
  await expect(replyActions).toHaveCSS("opacity", "0")
  await page.getByRole("button", { name: "Reset", exact: true }).focus()
})
