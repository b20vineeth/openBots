import { expect, test } from "@playwright/test"
import path from "node:path"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * Chrome-style workspace tabs in the real packaged Electron renderer.
 *
 * The tab engine (store, strip, reorder, close/reopen, persistence) already shipped but the
 * horizontal strip was hidden by `titlebar.css` and the vertical variant is disabled in `shell.tsx`,
 * so no tab UI rendered. These scenarios exercise the re-enabled strip end to end: one tab per
 * conversation, an active surface, new/close/reopen, switching, drag reordering, persistence across
 * a renderer restart, and both color schemes.
 */

const provider = createProviderFixture()
let harness: ReturnType<typeof createQuoteHarness>
const project = "Chrome Tabs"
/** The project needs a real source folder: a new chat in a folderless project asks for one first. */
const directory = path.join(import.meta.dirname, "artifacts", "project")

const shell = () => harness.page!
const strip = () => shell().locator('[data-slot="titlebar-tabs"]')
const slots = () => shell().locator("[data-titlebar-tab-slot]")
const activeSlot = () => shell().locator('[data-titlebar-tab-slot][data-active="true"]')
const activeTab = () => activeSlot().locator("[data-titlebar-tab]")
// Tab keys are `server\n/href`, so they identify tabs but cannot be embedded in a CSS selector.
const tabKeys = () => slots().evaluateAll((elements) => elements.map((el) => el.getAttribute("data-tab-key") ?? ""))

async function waitForTabs(count: number) {
  await expect.poll(() => slots().count(), { timeout: 90_000 }).toBe(count)
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider, { artifacts: `${import.meta.dirname}/artifacts` })
  await harness.launch()
  await harness.createProjectAt(project, directory)
  await harness.ask(project, "List the payment endpoints")
  await harness.ask(project, "Describe the refund flow")
  await waitForTabs(2)
})

test.afterAll(async () => {
  await harness.close()
  provider.stop()
})

test("OB-TABS-01 each conversation is a tab and the active tab is the raised surface", async () => {
  await expect(strip()).toBeVisible()
  await expect(activeSlot()).toHaveCount(1)

  const stripBox = await strip().boundingBox()
  expect(stripBox?.height ?? 0).toBeGreaterThanOrEqual(36)

  const active = await activeTab().evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      height: element.getBoundingClientRect().height,
      radius: Number.parseFloat(style.borderTopLeftRadius),
      surface: `${style.backgroundColor}|${style.backgroundImage}`,
      shadow: style.boxShadow,
      accent: getComputedStyle(element, "::after").backgroundColor,
    }
  })

  const inactive = await shell()
    .locator('[data-titlebar-tab-slot]:not([data-active="true"]) [data-titlebar-tab]')
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element)
      return `${style.backgroundColor}|${style.backgroundImage}`
    })

  // Chrome's tab row is 36-40px tall; the tab itself sits inside it with a rounded corner.
  expect(active.height).toBeGreaterThanOrEqual(30)
  expect(active.height).toBeLessThanOrEqual(34)
  expect(active.radius).toBeGreaterThanOrEqual(6)
  // The selected tab is a distinct, elevated surface rather than another flat strip cell.
  expect(active.shadow).not.toBe("none")
  expect(active.surface).not.toBe(inactive)
  // Brand red marker on the selected tab (#DC2626).
  expect(active.accent).toMatch(/rgb\(220,\s*38,\s*38\)/)

  await harness.capture("after-light")
})

test("OB-TABS-02 the new-tab button opens a draft tab and closing it keeps the tabs tidy", async () => {
  const before = await slots().count()
  await shell().locator('[data-action="titlebar-new-session"]').click()

  await waitForTabs(before + 1)
  // Electron serves the renderer from oc://, so the route lives on the tab link rather than page.url().
  await expect(activeSlot()).toHaveCount(1)
  await expect(activeSlot().locator("[data-titlebar-tab-link]")).toHaveAttribute("href", /new-session\?draftId=/)

  await activeSlot().hover()
  await activeSlot().locator('[data-slot="tab-close"] button').click()
  await waitForTabs(before)
})

test("OB-TABS-03 clicking a tab switches the conversation and active highlight", async () => {
  const first = slots().nth(0)
  const second = slots().nth(1)

  await first.locator("[data-titlebar-tab-link]").click()
  await expect(first).toHaveAttribute("data-active", "true")
  await expect(second).toHaveAttribute("data-active", "false")

  await second.locator("[data-titlebar-tab-link]").click()
  await expect(second).toHaveAttribute("data-active", "true")
  await expect(first).toHaveAttribute("data-active", "false")
})

test("OB-TABS-04 closing a tab keeps its conversation and Cmd/Ctrl+Shift+T reopens it", async () => {
  const keys = await tabKeys()
  const target = keys.at(-1)!
  const sessions = await harness.sessionIDs()
  const tab = slots().nth(keys.length - 1)

  await tab.locator("[data-titlebar-tab-link]").click()
  await expect(tab).toHaveAttribute("data-active", "true")
  await tab.hover()
  await tab.locator('[data-slot="tab-close"] button').click()

  await waitForTabs(keys.length - 1)
  // Closing a tab must not delete the conversation behind it.
  expect(await harness.sessionIDs()).toEqual(sessions)

  await shell().keyboard.press("Control+Shift+t")
  await waitForTabs(keys.length)
  await expect.poll(async () => (await tabKeys()).at(-1), { timeout: 30_000 }).toBe(target)
  await expect(slots().nth(keys.length - 1)).toHaveAttribute("data-active", "true")
})

test("OB-TABS-05 dragging a tab reorders the strip without losing any tab", async () => {
  const before = await tabKeys()
  const source = await slots().nth(0).boundingBox()
  const destination = await slots().nth(1).boundingBox()
  expect(source).not.toBeNull()
  expect(destination).not.toBeNull()

  // The strip activates a drag after 4px, as Chrome does, so move in small steps.
  await shell().mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2)
  await shell().mouse.down()
  await shell().mouse.move(source!.x + source!.width / 2 + 12, source!.y + source!.height / 2, { steps: 4 })
  await shell().mouse.move(destination!.x + destination!.width * 0.75, destination!.y + destination!.height / 2, {
    steps: 12,
  })
  await shell().mouse.up()

  await expect.poll(() => tabKeys(), { timeout: 30_000 }).not.toEqual(before)
  const after = await tabKeys()
  expect([...after].sort()).toEqual([...before].sort())
})

test("OB-TABS-06 tabs and their order survive a renderer restart", async () => {
  const before = await tabKeys()
  await shell().reload()
  await expect(shell().locator('[data-slot="sidebar-rail"]')).toBeVisible({ timeout: 120_000 })
  await expect.poll(() => strip().isVisible(), { timeout: 90_000 }).toBe(true)
  await expect.poll(() => tabKeys(), { timeout: 90_000 }).toEqual(before)
  await harness.capture("after-reload")
})

test("OB-TABS-07 the strip and active surface adapt to the dark theme", async () => {
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()

  await expect(strip()).toBeVisible()
  const surfaces = await shell().evaluate(() => {
    const active = document.querySelector('[data-titlebar-tab-slot][data-active="true"] [data-titlebar-tab]')
    const inactive = document.querySelector('[data-titlebar-tab-slot]:not([data-active="true"]) [data-titlebar-tab]')
    if (!active || !inactive) return undefined

    return {
      active: getComputedStyle(active).backgroundColor,
      inactive: getComputedStyle(inactive).backgroundColor,
      accent: getComputedStyle(active, "::after").backgroundColor,
    }
  })

  expect(surfaces).toBeDefined()
  expect(surfaces!.active).not.toBe(surfaces!.inactive)
  expect(surfaces!.accent).toMatch(/rgb\(220,\s*38,\s*38\)/)
  await harness.capture("after-dark")
})

test("OB-TABS-08 no duplicate tabs and no renderer errors", async () => {
  const keys = await tabKeys()
  expect(new Set(keys).size).toBe(keys.length)
  expect(harness.logs.filter((log) => log.startsWith("[pageerror]"))).toEqual([])
})
