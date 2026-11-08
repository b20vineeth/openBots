import { expect, test } from "@playwright/test"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * The Conversation Navigation popup must paint an opaque, theme-aware surface over the timeline.
 *
 * The regression this guards is a missing theme class: a panel with no background resolves to
 * `rgba(0, 0, 0, 0)`, so chat text shows through it. The test reads the real computed style in the
 * packaged Electron renderer instead of trusting the class list.
 */

const provider = createProviderFixture()
// The harness reads the fixture URL while it is constructed, so the fixture must be listening first.
let harness: ReturnType<typeof createQuoteHarness>
const project = "Navigation Popup"
const prefix = process.env.NAV_SHOT_PREFIX ?? "nav-popup"

const shell = () => harness.page!
const panel = () => shell().locator('[data-slot="conversation-nav-panel"]')
const trigger = () => shell().getByRole("button", { name: "Conversation navigation" })

async function openPopup() {
  if ((await panel().count()) > 0) return
  await trigger().click()
  await expect(panel()).toBeVisible()
}

function surface() {
  return panel().evaluate((element) => {
    const style = getComputedStyle(element)
    const rgb = style.backgroundColor.match(/rgba?\(([^)]+)\)/)?.[1].split(/[ ,/]+/).filter(Boolean).map(Number) ?? []
    const rect = element.getBoundingClientRect()
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 20)

    return {
      background: style.backgroundColor,
      // A missing token computes to `rgba(0, 0, 0, 0)`; an opaque token has no alpha channel at all.
      alpha: rgb.length === 4 ? rgb[3]! : 1,
      zIndex: Number(style.zIndex),
      floatsAboveChat: hit !== null && element.contains(hit),
    }
  })
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider)
  await harness.launch()
  await harness.createProject(project)
  await harness.ask(project, "Explain the payment API requirements")
})

test.afterAll(async () => {
  await harness.close()
  provider.stop()
})

test("OB33-NAV-01 navigation popup is opaque above the conversation in both themes", async () => {
  await openPopup()
  await harness.capture(`${prefix}-light`)
  const light = await surface()

  // Capture both themes before asserting, so a failing run still leaves complete evidence.
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await openPopup()
  await harness.capture(`${prefix}-dark`)
  const dark = await surface()

  expect(light.alpha, `light background was ${light.background}`).toBe(1)
  expect(light.zIndex).toBeGreaterThan(0)
  expect(light.floatsAboveChat).toBe(true)
  expect(dark.alpha, `dark background was ${dark.background}`).toBe(1)

  // Every existing tab stays reachable and selected while the surface is opaque.
  for (const name of [/^search/, /^outline/, /^bookmarks/, /^pins/, /^checkpoints/, /^summary/]) {
    const tab = panel().getByRole("tab", { name })
    await tab.click()
    await expect(tab).toHaveAttribute("aria-selected", "true")
  }

  await panel().getByRole("button", { name: "Close", exact: true }).click()
  await expect(panel()).toHaveCount(0)
  expect(dark.zIndex).toBeGreaterThan(0)
  expect(dark.floatsAboveChat).toBe(true)
  expect(harness.logs.filter((log) => log.startsWith("[pageerror]"))).toEqual([])
})
