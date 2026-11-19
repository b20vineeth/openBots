import { expect, test, type Page } from "@playwright/test"
import { assistantMessage, setupTimeline, textPart, userMessage, userText } from "../utils/timeline"

test.use({ serviceWorkers: "block" })

const reply = [
  "First paragraph of the assistant reply with enough words that it wraps across several lines in a normal chat window.",
  "Second paragraph keeps the conversation length realistic so the quote control has to choose between the space above and below the selected text.",
  "Final line marker for selection.",
].join("\n\n")

type SelectionKind = "all" | "word" | "first-line" | "last-line" | "right-edge"

async function select(page: Page, role: "user" | "assistant", kind: SelectionKind) {
  await page.evaluate(
    ({ role, kind }) => {
      const host = document.querySelector(`[data-quote-role="${role}"]`)
      const userText = host?.querySelector('[data-slot="user-message-text"]')
      const paragraphs = [...(host?.querySelectorAll('[data-component="markdown"] p') ?? [])]
      const target = userText ?? paragraphs[0]
      if (!target) throw new Error(`no selectable ${role} text`)

      const nodes: Text[] = []
      const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if ((node.textContent ?? "").trim().length > 0) nodes.push(node as Text)
      }
      if (nodes.length === 0) throw new Error("no text nodes")

      const range = document.createRange()
      if (kind === "all") range.selectNodeContents(target)
      if (kind === "word") {
        range.setStart(nodes[0]!, 0)
        range.setEnd(nodes[0]!, Math.min(12, nodes[0]!.length))
      }
      if (kind === "first-line") {
        range.setStart(nodes[0]!, 0)
        range.setEnd(nodes[0]!, Math.min(18, nodes[0]!.length))
      }
      if (kind === "last-line" || kind === "right-edge") {
        const last = nodes.at(-1)!
        const start = kind === "last-line" ? 0 : Math.max(0, last.length - 10)
        range.setStart(last, start)
        range.setEnd(last, last.length)
      }

      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
    },
    { role, kind },
  )
  await expect(page.locator('[data-component="selection-quote"]')).toBeVisible()
}

async function clearOfChrome(page: Page) {
  const data = await page.evaluate(() => {
    const quote = document.querySelector('[data-component="selection-quote"]')?.getBoundingClientRect()
    if (!quote) return { missing: true as const }
    const selection = window.getSelection()
    const ranges =
      selection && selection.rangeCount > 0 ? [...selection.getRangeAt(0).getClientRects()] : ([] as DOMRect[])
    const chrome = [
      ...document.querySelectorAll(
        '[data-slot="session-turn-message-header"], [data-component="conversation-message-actions"]',
      ),
    ].map((element) => element.getBoundingClientRect())
    const hit = (box: DOMRect) =>
      quote.left < box.right - 0.5 &&
      quote.right > box.left + 0.5 &&
      quote.top < box.bottom - 0.5 &&
      quote.bottom > box.top + 0.5
    return {
      missing: false as const,
      quote: { top: quote.top, bottom: quote.bottom, left: quote.left, right: quote.right },
      selectionRects: ranges.length,
      overlapsSelection: ranges.filter(hit).length,
      overlapsChrome: chrome.filter(hit).length,
      insideViewport:
        quote.left >= 0 && quote.top >= 0 && quote.right <= innerWidth && quote.bottom <= innerHeight,
    }
  })

  expect(data.missing, "the quote control is not rendered").toBe(false)
  if (data.missing) return

  expect(data.selectionRects, "selection produced no client rects").toBeGreaterThan(0)
  expect(data.overlapsSelection, "quote control covers the selected text").toBe(0)
  expect(data.overlapsChrome, "quote control covers a header or message action bar").toBe(0)
  expect(data.insideViewport, "quote control overflows the viewport").toBe(true)

  return data.quote
}

async function shoot(page: Page, name: string) {
  const prefix = process.env.SHOT_PREFIX
  if (!prefix) return
  const directory = process.env.SHOT_DIR ?? "e2e/test-results"
  await page.screenshot({ path: `${directory}/${prefix}-${name}.png` })
}

test("selecting a whole message keeps the quote control off the header, actions, and text", async ({ page }) => {
  await setupTimeline(page, {
    messages: [
      userMessage([
        userText(
          "A long user prompt that wraps onto a second line because it keeps going for geometry measurements and a very long unbroken token abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz.",
          { id: "prt_user" },
        ),
      ]),
      assistantMessage([textPart("prt_answer", reply)]),
    ],
  })
  await expect(page.locator('[data-quote-role="user"] [data-slot="user-message-text"]')).toBeVisible()

  await select(page, "user", "all")
  await shoot(page, "user-all")
  await clearOfChrome(page)

  // Long unbroken text wraps instead of widening the bubble past the timeline.
  const overflow = await page
    .locator('[data-slot="user-message-text"]')
    .first()
    .evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)

  // Scrolling re-measures the selection and keeps the control clear.
  const scroller = page.locator('[data-slot="session-timeline-scroll"]').first()
  await scroller.evaluate((element) => (element.scrollTop = Math.max(0, element.scrollTop - 30)))
  await page.waitForTimeout(150)
  await clearOfChrome(page)
})

test("a single word and the first line stay clear of the message action bar", async ({ page }) => {
  await setupTimeline(page, {
    messages: [userMessage([userText("Short prompt", { id: "prt_user_short" })]), assistantMessage([textPart("prt_answer", reply)])],
  })
  await expect(page.locator('[data-component="markdown"]')).toBeVisible()

  await select(page, "assistant", "word")
  await shoot(page, "assistant-word")
  await clearOfChrome(page)

  await page.mouse.click(4, 4)
  await select(page, "assistant", "first-line")
  await clearOfChrome(page)
})

test("the last line and text at the right edge stay inside the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 760 })
  await setupTimeline(page, {
    messages: [userMessage([userText("Prompt", { id: "prt_user_edge" })]), assistantMessage([textPart("prt_answer", reply)])],
    viewport: { width: 900, height: 760 },
  })
  await expect(page.locator('[data-component="markdown"]')).toBeVisible()

  await select(page, "assistant", "last-line")
  const last = await clearOfChrome(page)
  expect(last!.right).toBeLessThanOrEqual(900)

  await page.mouse.click(4, 4)
  await select(page, "assistant", "right-edge")
  await shoot(page, "assistant-right-edge")
  await clearOfChrome(page)
})

test("a narrow chat window keeps the control outside the selection", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 720 })
  await setupTimeline(page, {
    messages: [userMessage([userText("Narrow prompt that wraps", { id: "prt_user_narrow" })]), assistantMessage([textPart("prt_answer", reply)])],
    viewport: { width: 760, height: 720 },
  })
  await expect(page.locator('[data-quote-role="user"] [data-slot="user-message-text"]')).toBeVisible()

  await select(page, "user", "all")
  await shoot(page, "narrow-user-all")
  await clearOfChrome(page)
})

test("quoting the selection still appends it to the composer", async ({ page }) => {
  await setupTimeline(page, {
    messages: [userMessage([userText("Prompt for quoting", { id: "prt_user_quote" })]), assistantMessage([textPart("prt_answer", reply)])],
  })
  await expect(page.locator('[data-component="markdown"]')).toBeVisible()

  await select(page, "assistant", "word")
  const selected = await page.evaluate(() => window.getSelection()?.toString() ?? "")
  await page.locator('[data-slot="selection-quote-trigger"]').click()

  await expect(page.locator('[data-component="selection-quote"]')).toHaveCount(0)
  await expect(page.locator('[data-slot="composer-quote-text"]').first()).toContainText(selected)
  await expect(page.locator('[data-component="composer-editor"]')).toBeFocused()
})
