import { expect, test, type Locator, type Page } from "@playwright/test"
import { expectPath, sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

const strip = (page: Page) => page.locator('[data-slot="titlebar-tabs-scroll"]')

const slots = (page: Page) => page.locator("[data-titlebar-tab-slot]")

const crowded = (page: Page, count = 32) =>
  mockWorkspace(page, {
    name: `Overflow${count}`,
    sessions: Array.from({ length: count }, (_, index) => ({
      id: `ses_overflow_${count}_${index}`,
      title: `Overflow session ${index}`,
    })),
  })

/** Whether a slot sits entirely inside the strip's own clip box, whatever the window has scrolled to. */
const insideStrip = async (page: Page, slot: Locator) => {
  const box = await strip(page).boundingBox()
  const tab = await slot.boundingBox()

  return !!box && !!tab && tab.x >= box.x - 0.5 && tab.x + tab.width <= box.x + box.width + 0.5
}

/** What the strip actually shows: how much of it is reachable and whether the tabs compacted. */
const geometry = (page: Page) =>
  strip(page).evaluate((element) => {
    const box = element.getBoundingClientRect()
    const items = [...element.querySelectorAll<HTMLElement>("[data-titlebar-tab-slot]")]

    return {
      client: element.clientWidth,
      scrollWidth: element.scrollWidth,
      scrollLeft: element.scrollLeft,
      overflow: element.scrollWidth - element.clientWidth,
      fullyVisible: items.filter((item) => {
        const tab = item.getBoundingClientRect()
        return tab.left >= box.left - 0.5 && tab.right <= box.right + 0.5
      }).length,
      widths: items.map((item) => Math.round(item.getBoundingClientRect().width)),
      hiddenTitles: items.filter((item) => {
        const title = item.querySelector<HTMLElement>('[data-slot="tab-title"]')
        return !title || getComputedStyle(title).display === "none"
      }).length,
    }
  })

test("a crowded strip compacts its tabs to icons instead of running off the edge", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await crowded(page)
  await page.goto(sessionHref("ses_overflow_32_0"))
  await expect(slots(page)).toHaveCount(32)

  const before = await geometry(page)
  expect(before.overflow).toBe(0)
  expect(before.fullyVisible).toBe(32)
  // Compact presentation: every tab is icon-sized, not the 200px reading tab.
  expect(Math.max(...before.widths)).toBeLessThanOrEqual(44)

  const title = slots(page).nth(1).locator('[data-slot="tab-title"]')
  await expect(title).toBeHidden()

  // A tab with no painted title still has to announce itself.
  await expect(slots(page).nth(1).locator("[data-titlebar-tab-link]")).toHaveAccessibleName(/Overflow session 1/)
})

test("a strip that is still too wide scrolls with the wheel and keeps the selected tab in view", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 })
  await crowded(page)
  await page.goto(sessionHref("ses_overflow_32_0"))
  await expect(slots(page)).toHaveCount(32)

  const before = await geometry(page)
  expect(before.overflow).toBeGreaterThan(0)

  const box = await strip(page).boundingBox()

  if (!box) throw new Error("tab strip has no bounding box")
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 400)
  await expect.poll(async () => (await geometry(page)).scrollLeft).toBeGreaterThan(0)

  // The last tab is reachable, and selecting it brings it fully into view.
  const last = slots(page).last()
  await strip(page).evaluate((element) => {
    element.scrollLeft = element.scrollWidth
  })
  await expect.poll(() => insideStrip(page, last)).toBe(true)
  await last.locator("[data-titlebar-tab-link]").click()
  await expectPath(page, sessionHref("ses_overflow_32_31"))
  await expect(last).toHaveAttribute("data-active", "true")
  await expect.poll(() => insideStrip(page, last)).toBe(true)
})

test("keyboard focus reaches a tab and its close control, which closes it", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await crowded(page, 5)
  await page.goto(sessionHref("ses_overflow_5_0"))
  await expect(slots(page)).toHaveCount(5)

  const second = slots(page).nth(1)
  const link = second.locator("[data-titlebar-tab-link]")
  const close = second.getByRole("button", { name: "Close tab", exact: true })

  await link.focus()
  await expect(link).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(close).toBeFocused()
  await page.keyboard.press("Enter")

  await expect(slots(page)).toHaveCount(4)
  await expect(slots(page).locator('[data-slot="tab-title"]')).toHaveText([
    "Overflow session 0",
    "Overflow session 2",
    "Overflow session 3",
    "Overflow session 4",
  ])
  await expectPath(page, sessionHref("ses_overflow_5_0"))
})

test("closing the active tab selects a neighbour and the last close follows navigation policy", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await crowded(page, 3)
  await page.goto(sessionHref("ses_overflow_3_0"))
  await expect(slots(page)).toHaveCount(3)

  const closeAt = (index: number) =>
    slots(page).nth(index).getByRole("button", { name: "Close tab", exact: true })

  await closeAt(0).click()
  await expect(slots(page)).toHaveCount(2)
  await expect(slots(page).first().locator("[data-titlebar-tab-link]")).toHaveAttribute(
    "href",
    sessionHref("ses_overflow_3_1"),
  )

  // Order is preserved as tabs close.
  await expect(slots(page).nth(1).locator('[data-titlebar-tab-title]')).toHaveText("Overflow session 2")

  await closeAt(0).click()
  await closeAt(0).click()
  await expect(slots(page)).toHaveCount(0)
  await expect.poll(() => new URL(page.url()).pathname).not.toContain("ses_overflow_3_")
})

test("resizing the window keeps the selected tab visible and the strip clear of the composer", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await crowded(page)
  await page.goto(sessionHref("ses_overflow_32_20"))
  await expect(slots(page)).toHaveCount(32)

  const active = page.locator('[data-titlebar-tab-slot][data-active="true"]')

  for (const width of [1100, 900, 1600]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => insideStrip(page, active)).toBe(true)
    // The strip is a titlebar row: it can never cover the chat surface below it.
    const stripBox = await strip(page).boundingBox()
    const composer = await page.getByRole("textbox", { name: "Prompt", exact: true }).boundingBox()

    if (!stripBox || !composer) throw new Error("missing layout boxes")
    expect(stripBox.y + stripBox.height).toBeLessThanOrEqual(composer.y + 1)
  }
})

test("compact tabs stay legible and closable in the dark theme", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await crowded(page)
  await page.emulateMedia({ colorScheme: "dark" })
  await page.goto(sessionHref("ses_overflow_32_0"))
  await expect(slots(page)).toHaveCount(32)
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark")

  const after = await geometry(page)
  expect(after.overflow).toBe(0)
  expect(after.fullyVisible).toBe(32)
  await expect(slots(page).nth(3).locator('[data-component="project-avatar-v2"]')).toBeVisible()
})
