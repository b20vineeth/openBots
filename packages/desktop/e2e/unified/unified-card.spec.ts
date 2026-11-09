import { expect, test } from "@playwright/test"
import path from "node:path"
import { createProviderFixture } from "../support/quote-provider"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"

/**
 * Unified assistant response card in the real Electron application.
 *
 * The production renderer, timeline, projection and virtualizer are unchanged; only the model is
 * scripted. A reply and the execution notices produced for it must read as one card with one
 * OpenBots header, and a notice-only row must never become an empty reply card.
 */

const provider = createProviderFixture()
const artifacts = path.join(import.meta.dirname, "artifacts")
let harness: QuoteHarness
let sequence = 0

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider, { artifacts })
  await harness.launch()
  await harness.resize(1280, 900)
})

test.afterAll(async () => {
  await harness?.close()
  provider?.stop()
})

const page = () => harness.page!
const reply = () =>
  page().locator('[data-slot="session-turn-assistant-content"]').filter({ hasText: "Employee REST API" })
const headers = () => page().locator('[data-slot="session-turn-message-header"][data-role="assistant"]')
// Scoped to the reply's own row: the session also carries its own leading activity strip.
const replyRow = () => page().locator('[data-timeline-row="AssistantPart"]').filter({ hasText: "Employee REST API" })
const activity = () => replyRow().locator('[data-component="context-tool-group-trigger"]')
const noticeStrip = () => page().locator('[data-timeline-row="AssistantPart"][data-assistant-notices-only]')

async function capture(name: string) {
  const file = await harness.capture(name)
  console.log(`[e2e-unified] ${path.basename(file)}`)
  return file
}

test("keeps one card and one header for a reply without activity", async () => {
  await harness.createProject(`unified-plain-${++sequence}`)
  await harness.ask(`unified-plain-${sequence}`, "Create a payment API")

  await expect(reply()).toHaveCount(1)
  await expect(reply()).toBeVisible({ timeout: 60_000 })
  await expect(headers()).toHaveCount(1)
  await expect(activity()).toHaveCount(0)

  // One outer border around the reply, with the existing OpenBots tint and radius.
  const card = await reply().evaluate((element) => {
    const style = getComputedStyle(element)
    return { width: style.borderTopWidth, radius: style.borderTopLeftRadius, padding: style.padding }
  })
  expect(card.width).toBe("1px")
  expect(card.radius).toBe("14px")
  expect(card.padding).toBe("12px 14px")

  await capture("unified-card-plain-dark")
})

test("renders a notice-only row as compact activity instead of an empty reply card", async () => {
  await expect(noticeStrip()).toHaveCount(1)
  const strip = noticeStrip().first()
  await expect(strip).toBeVisible({ timeout: 30_000 })

  // The strip carries no author line and no card outline of its own.
  await expect(strip.locator('[data-slot="session-turn-message-header"]')).toHaveCount(0)
  const chrome = await strip
    .locator('[data-slot="session-turn-assistant-content"]')
    .evaluate((element) => {
      const style = getComputedStyle(element)
      return { width: style.borderTopWidth, background: style.backgroundColor }
    })
  expect(chrome.width).toBe("0px")
  expect(chrome.background).toBe("rgba(0, 0, 0, 0)")

  // It is the compact, expandable activity section, counted from the real notices.
  const trigger = strip.locator('[data-component="context-tool-group-trigger"]')
  const disclosure = strip.locator('[data-slot="collapsible-trigger"]').first()
  await expect(trigger).toContainText("1 execution update")
  await expect(disclosure).toHaveAttribute("aria-expanded", "false")

  await capture("unified-notice-activity-collapsed-dark")

  await trigger.click()
  await expect(disclosure).toHaveAttribute("aria-expanded", "true")
  await expect(strip.locator('[data-slot="session-timeline-notice"]').first()).toContainText("Agent changed")
  await capture("unified-notice-activity-expanded-dark")
})

test("keeps the unified card and activity readable in light theme and a narrow window", async () => {
  await harness.resize(1280, 900)
  // Apply the stored light scheme to the document root, the same attribute the theme runtime sets,
  // so the tokens are checked without depending on the sidebar entry at this window size.
  await page().evaluate(() => document.documentElement.setAttribute("data-color-scheme", "light"))
  await expect(reply()).toBeVisible()
  await capture("unified-card-light")

  await harness.resize(460, 900)
  await reply().scrollIntoViewIfNeeded()
  await expect(reply()).toBeVisible()
  await capture("unified-card-narrow-light")

  await page().evaluate(() => document.documentElement.setAttribute("data-color-scheme", "dark"))
  await harness.resize(1280, 900)

  const errors = harness.logs.filter((log) => log.startsWith("[pageerror]"))
  expect(errors).toEqual([])
})
