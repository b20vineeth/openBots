import { expect, test, type Locator, type Page } from "@playwright/test"
import { T0 } from "../utils/app"
import { openSession } from "../utils/workspace"

const session = { id: "ses_composer_width", title: "Composer width" }

const message = (id: string, text: string) => ({
  id,
  type: "user" as const,
  text,
  time: { created: T0 },
})

const open = (page: Page) =>
  openSession(page, {
    name: "ComposerWidth",
    sessions: [session],
    pageMessages: () => ({ items: [message("msg_width_1", "A message that shares the composer's column")] }),
  })

const box = (locator: Locator) =>
  locator.evaluate((el) => {
    const rect = el.getBoundingClientRect()

    return { left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) }
  })

const dock = (page: Page) => page.locator('[data-component="session-composer-dock"] > div')
const row = (page: Page) => page.locator("[data-timeline-row]").first()
const editor = (page: Page) => page.locator('[data-component="composer-editor"]')

/** The composer tracks the conversation column: same left edge and same width at every panel size. */
async function expectSharedColumn(page: Page) {
  const [dockBox, rowBox] = await Promise.all([box(dock(page)), box(row(page))])

  expect(Math.abs(dockBox.left - rowBox.left), `composer left ${dockBox.left} vs column ${rowBox.left}`).toBeLessThanOrEqual(1)
  expect(Math.abs(dockBox.width - rowBox.width), `composer width ${dockBox.width} vs column ${rowBox.width}`).toBeLessThanOrEqual(1)
}

async function expectComposerUsable(page: Page) {
  // No control is pushed outside the composer, and the panel does not scroll sideways.
  const overflow = await dock(page).evaluate((el) => el.scrollWidth - el.clientWidth)

  expect(overflow).toBeLessThanOrEqual(0)
  await expect(page.locator('[data-action="composer-submit"]')).toBeVisible()
  await expect(page.locator('[data-action="composer-model"]')).toBeVisible()
  await expect(page.locator('[data-action="composer-attach"]')).toBeVisible()
  await expect(editor(page)).toBeVisible()
}

test("the composer shares the conversation column at every viewport", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)

  for (const width of [1440, 1200, 900, 768]) {
    await page.setViewportSize({ width, height: 900 })
    await expectSharedColumn(page)
    await expectComposerUsable(page)
  }
})

test("the composer follows the sidebar opening and closing", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 })
  await open(page)

  const expanded = await box(dock(page))
  await page.getByRole("button", { name: "Toggle sidebar", exact: true }).click()
  await expect.poll(async () => (await box(dock(page))).width).toBeGreaterThan(expanded.width)
  await expectSharedColumn(page)
  await expectComposerUsable(page)

  await page.getByRole("button", { name: "Toggle sidebar", exact: true }).click()
  await expect.poll(async () => (await box(dock(page))).width).toBe(expanded.width)
  await expectSharedColumn(page)
})

test("the composer follows the review panel opening and closing", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)

  const full = await box(dock(page))
  await page.locator('[data-slot="session-review-toggle"]').click()
  await expect.poll(async () => (await box(dock(page))).width).toBeLessThan(full.width)
  await expectSharedColumn(page)
  await expectComposerUsable(page)

  await page.locator('[data-slot="session-review-toggle"]').click()
  await expect.poll(async () => (await box(dock(page))).width).toBe(full.width)
  await expectSharedColumn(page)
})

test("resizing keeps the draft, the focus and the composer height bounded", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)

  const text = ["first line", "second line", "third line"].join("\n")

  await editor(page).click()
  await page.keyboard.type("first line")
  await page.keyboard.press("Shift+Enter")
  await page.keyboard.type("second line")
  await page.keyboard.press("Shift+Enter")
  await page.keyboard.type("third line")
  await expect(editor(page)).toHaveText(text)

  for (const width of [900, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(editor(page)).toHaveText(text)
    await expect(editor(page)).toBeFocused()
    await expectSharedColumn(page)
  }

  const dockBox = await dock(page).evaluate((el) => el.getBoundingClientRect())
  expect(dockBox.height).toBeLessThan(900 * 0.6)
})

test("multiline typing grows the composer and then scrolls inside it", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 })
  await open(page)

  const before = await editor(page).evaluate((el) => el.getBoundingClientRect().height)
  await editor(page).click()
  for (let line = 0; line < 24; line++) {
    await page.keyboard.type(`line ${line}`)
    await page.keyboard.press("Shift+Enter")
  }

  const after = await editor(page).evaluate((el) => el.getBoundingClientRect().height)
  expect(after).toBeGreaterThan(before)

  // Growth stops at the composer's existing cap, and the text then scrolls inside that viewport.
  const scroller = page.locator('[data-component="composer-scroll"] .scroll-view__viewport')
  const geometry = await scroller.evaluate((el) => ({
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
  }))

  expect(geometry.scrollHeight).toBeGreaterThan(geometry.clientHeight)
  expect(geometry.clientHeight).toBeLessThanOrEqual(180)
  await expectComposerUsable(page)
  await expect(page.locator('[data-action="composer-submit"]')).toBeVisible()
})
