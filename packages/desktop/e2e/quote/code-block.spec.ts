import { expect, test } from "@playwright/test"
import path from "node:path"
import { createQuoteHarness } from "./harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * Code blocks in a real reply: the block names its language, keeps its fences' content, and stays
 * inside one assistant card. A question keeps the turn a plain reply; a create request would be
 * planned and never answer with text.
 */

const provider = createProviderFixture()
let harness: ReturnType<typeof createQuoteHarness>
const project = "Code View"

const longLines = Array.from({ length: 42 }, (_, index) => `echo "step ${index + 1}"`)

const reply = [
  "Here is the same change in three languages.",
  "",
  "```java",
  "public class Example {",
  "  public static void main(String[] args) {",
  '    System.out.println("Hello OpenBots");',
  "  }",
  "}",
  "```",
  "",
  "```sql",
  "SELECT id, name FROM employees WHERE active = 1;",
  "```",
  "",
  "```json",
  '{ "passed": 128, "failed": 4 }',
  "```",
  "",
  "```bash",
  ...longLines,
  "```",
  "",
  "Plain output without a fence stays text.",
].join("\n")

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider)
  await harness.launch()
  await harness.createProjectAt(project, path.join(harness.backend.home, "projects", "code-view"))
})

test.afterAll(async () => {
  await harness.close()
  provider.stop()
})

test("code blocks name their language and keep the card layout", async () => {
  provider.setChat(reply)
  const session = await harness.ask(project, "Which languages show the same greeting?")

  await expect
    .poll(async () => (await harness.messages(session)).some((message) => message.type === "assistant"))
    .toBe(true)

  const shell = harness.page!
  const labels = shell.locator('[data-slot="markdown-code-language"]')
  await expect(labels).toHaveCount(4, { timeout: 60_000 })
  await expect(labels).toHaveText(["Java", "SQL", "JSON", "Bash"])

  // The block content is the fence's content, tokenised, never re-interpreted as HTML.
  const java = shell.locator('[data-component="markdown-code"]').first()
  await expect(java.locator("code")).toContainText("public class Example")
  await expect(java.locator('[data-slot="markdown-code-header"] [data-slot="markdown-copy-button"]')).toHaveCount(1)

  // The block sits inside the reply card rather than outside it, and the header adds no border.
  await expect(
    shell.locator('[data-slot="session-turn-assistant-content"] [data-component="markdown-code"]'),
  ).toHaveCount(4)
  await expect(java.locator('[data-slot="markdown-code-header"]')).toHaveCSS("border-top-width", "0px")

  await harness.capture("code-blocks")
})

test("code blocks number their lines and collapse only when long", async () => {
  const shell = harness.page!
  const blocks = shell.locator('[data-component="markdown-code"]')
  await expect(blocks).toHaveCount(4, { timeout: 60_000 })

  // The gutter exists exactly where there is more than one line, and numbers every line of it.
  const fences = await blocks.evaluateAll((elements) =>
    elements.map((element) => {
      const text = element.querySelector("code")?.textContent ?? ""

      return {
        lines: (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n").length,
        numbers: element.querySelector('[data-slot="markdown-code-gutter"]')?.textContent,
      }
    }),
  )

  expect(fences[0].lines).toBe(5)
  for (const fence of fences.slice(0, 3)) {
    if (fence.lines < 2) {
      expect(fence.numbers).toBeUndefined()
      continue
    }

    expect(fence.numbers?.split("\n")).toEqual(Array.from({ length: fence.lines }, (_, line) => String(line + 1)))
  }

  // Short blocks offer no collapse control; the 42-line fence does, and starts collapsed.
  const short = blocks.nth(0)
  await expect(short.locator('[data-slot="markdown-code-toggle"]')).toHaveCount(0)

  const long = blocks.nth(3)
  await expect(long).toHaveAttribute("data-collapsed", "true")
  const toggle = long.locator('[data-slot="markdown-code-toggle"]')
  await expect(toggle).toHaveText("Show all 42 lines")
  await expect(toggle).toHaveAttribute("aria-expanded", "false")

  // Collapsing clips the height only: the last line is still the fence's own text.
  await expect(long.locator("code")).toContainText('echo "step 42"')
  const collapsed = await long.locator("pre").boundingBox()

  await toggle.click()
  await expect(long).toHaveAttribute("data-collapsed", "false")
  await expect(toggle).toHaveText("Show less")
  const expanded = await long.locator("pre").boundingBox()

  expect(collapsed?.height ?? 0).toBeLessThan(expanded?.height ?? 0)
  await harness.capture("code-blocks-line-numbers")

  // Folding again restores the compact view without losing content.
  await long.locator('[data-slot="markdown-code-toggle"]').click()
  await expect(long).toHaveAttribute("data-collapsed", "true")
  await expect(long.locator("code")).toContainText('echo "step 42"')
})

const javaLines = [
  "import java.util.List;",
  "",
  "@Service",
  "public class PaymentGateway {",
  "  private final PaymentRepository repository;",
  "",
  "  public PaymentGateway(PaymentRepository repository) {",
  "    this.repository = repository;",
  "  }",
  "",
  "  public Payment charge(Payment payment) {",
  "    if (payment == null) {",
  '      throw new IllegalArgumentException("payment is required");',
  "    }",
  "    List<Payment> existing = repository.findByReference(payment.reference());",
  "    if (!existing.isEmpty()) {",
  "      return existing.get(0);",
  "    }",
  "    return repository.save(payment);",
  "  }",
  "}",
]

const pythonLines = Array.from({ length: 100 }, (_, index) => `VALUE_${index + 1} = ${index + 1}`)

const jsLines = ["// adds two numbers", "export function add(first, second) {", "  const total = first + second;", "  return total;", "}"]

const wideLine = `const fingerprint = "${"0123456789".repeat(48)}";`

const foldReply = [
  "The gateway, a helper module and a fixture.",
  "",
  "```java",
  ...javaLines,
  "```",
  "",
  "```python",
  ...pythonLines,
  "```",
  "",
  "```javascript",
  ...jsLines,
  "```",
  "",
  "```javascript",
  wideLine,
  "```",
].join("\n")

test("a folded block scrolls to its last line, expands fully and keeps long lines whole", async () => {
  provider.setChat(foldReply)
  await harness.ask(project, "Show me the payment gateway and its helpers")
  const shell = harness.page!
  const blocks = shell.locator('[data-component="markdown-code"]')
  await expect(blocks).toHaveCount(4, { timeout: 60_000 })

  // The reported case: 21 Java lines, folded because the block is longer than the fold threshold.
  const java = blocks.nth(0)
  const scroller = java.locator("pre")
  const toggle = java.locator('[data-slot="markdown-code-toggle"]')
  await expect(java).toHaveAttribute("data-collapsed", "true")
  await expect(toggle).toHaveText("Show all 21 lines")
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  const numbers = await java.locator('[data-slot="markdown-code-gutter"]').evaluate((element) => element.textContent)
  expect(numbers?.split("\n")).toEqual(Array.from({ length: 21 }, (_, line) => String(line + 1)))

  // Folded means bounded height, not lost lines: the block itself scrolls to its last line.
  const folded = await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight

    return {
      clips: element.scrollHeight > element.clientHeight,
      atEnd: Math.abs(element.scrollTop - (element.scrollHeight - element.clientHeight)) <= 1,
    }
  })

  expect(folded.clips).toBe(true)
  expect(folded.atEnd).toBe(true)
  expect(
    await scroller.evaluate((element) => {
      const code = element.querySelector("code")

      if (code === null) return false
      const box = element.getBoundingClientRect()
      const last = code.getBoundingClientRect()

      return last.bottom <= box.bottom + 1 && last.bottom > box.top
    }),
  ).toBe(true)
  // The evidence frames the block itself, at the fold's end and then at its start.
  await java.scrollIntoViewIfNeeded()
  await harness.capture("code-block-folded-bottom")

  await scroller.evaluate((element) => {
    element.scrollTop = 0
  })
  await harness.capture("code-block-folded")

  // A wheel over the block scrolls the code, and keeps the header above it.
  await scroller.hover()
  await shell.mouse.wheel(0, 400)
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await expect(java.locator('[data-slot="markdown-code-header"]')).toBeInViewport()

  // The scroll region is reachable by keyboard, and scrolling it does not need the mouse.
  await scroller.evaluate((element) => {
    element.scrollTop = 0
  })
  expect(await scroller.evaluate((element) => element.focus() === undefined && document.activeElement === element)).toBe(
    true,
  )
  await shell.keyboard.press("PageDown")
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)

  // At its edges the block hands back to the chat: folded code never traps the reader. The transcript
  // starts at its own top so both directions have somewhere to go, whatever the reply's length.
  const viewport = shell.locator('[data-slot="session-timeline-scroll"] .scroll-view__viewport')
  await viewport.evaluate((element) => element.focus())
  await shell.keyboard.press("Home")
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeLessThan(50)

  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await scroller.hover()
  const chatBefore = await viewport.evaluate((element) => element.scrollTop)
  await shell.mouse.wheel(0, 300)
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(chatBefore)

  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight
    element.focus()
  })
  const chatAfterWheel = await viewport.evaluate((element) => element.scrollTop)
  await shell.keyboard.press("PageDown")
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(chatAfterWheel)

  // Expanding removes the bound: every line is on screen and the control offers the way back.
  await toggle.click()
  await expect(java).toHaveAttribute("data-collapsed", "false")
  await expect(toggle).toHaveText("Show less")
  await expect(toggle).toHaveAttribute("aria-expanded", "true")
  expect(await scroller.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true)
  await expect(java.locator("code")).toContainText("return repository.save(payment);")
  await java.scrollIntoViewIfNeeded()
  await harness.capture("code-block-expanded")

  await toggle.click()
  await expect(java).toHaveAttribute("data-collapsed", "true")
  await expect(toggle).toHaveText("Show all 21 lines")

  // A 100-line block stays bounded too, and states how much it hides.
  const python = blocks.nth(1)
  await expect(python).toHaveAttribute("data-collapsed", "true")
  await expect(python.locator('[data-slot="markdown-code-toggle"]')).toHaveText("Show all 100 lines")
  expect(await python.locator("pre").evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)

  // A short block is neither folded nor scroll-bound.
  const short = blocks.nth(2)
  await expect(short.locator('[data-slot="markdown-code-toggle"]')).toHaveCount(0)
  expect(await short.locator("pre").evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true)

  // A line wider than any window scrolls sideways to its last character instead of being clipped.
  const wide = await blocks.nth(3).locator("pre").evaluate((element) => {
    element.scrollLeft = element.scrollWidth

    return {
      overflows: element.scrollWidth > element.clientWidth + 1,
      atEnd: Math.abs(element.scrollLeft - (element.scrollWidth - element.clientWidth)) <= 1,
    }
  })

  expect(wide.overflows).toBe(true)
  expect(wide.atEnd).toBe(true)

  // Both schemes keep the scroll region legible, with a scrollbar drawn from the theme's tokens.
  for (const scheme of ["light", "dark"] as const) {
    await harness.openAppearance()
    await harness.selectScheme(scheme)
    await harness.closeSettings()
    await java.scrollIntoViewIfNeeded()
    await harness.capture(`code-block-${scheme}`)
  }

  // A small window narrows the card without letting the block push the page sideways.
  await harness.resize(900, 700)
  expect(await shell.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  expect(await blocks.nth(0).locator("pre").evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
    true,
  )
  await harness.capture("code-block-small-window")
  await harness.resize(1280, 900)
})
