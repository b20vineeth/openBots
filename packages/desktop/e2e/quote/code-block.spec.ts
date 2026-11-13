import { expect, test } from "@playwright/test"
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
  await harness.createProject(project)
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
  await expect(toggle).toHaveText("Collapse")
  const expanded = await long.locator("pre").boundingBox()

  expect(collapsed?.height ?? 0).toBeLessThan(expanded?.height ?? 0)
  await harness.capture("code-blocks-line-numbers")

  // Folding again restores the compact view without losing content.
  await long.locator('[data-slot="markdown-code-toggle"]').click()
  await expect(long).toHaveAttribute("data-collapsed", "true")
  await expect(long.locator("code")).toContainText('echo "step 42"')
})
