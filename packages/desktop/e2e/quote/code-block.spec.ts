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
  await expect(labels).toHaveCount(3, { timeout: 60_000 })
  await expect(labels).toHaveText(["Java", "SQL", "JSON"])

  // The block content is the fence's content, tokenised, never re-interpreted as HTML.
  const java = shell.locator('[data-component="markdown-code"]').first()
  await expect(java.locator("code")).toContainText("public class Example")
  await expect(java.locator('[data-slot="markdown-code-header"] [data-slot="markdown-copy-button"]')).toHaveCount(1)

  // The block sits inside the reply card rather than outside it, and the header adds no border.
  await expect(
    shell.locator('[data-slot="session-turn-assistant-content"] [data-component="markdown-code"]'),
  ).toHaveCount(3)
  await expect(java.locator('[data-slot="markdown-code-header"]')).toHaveCSS("border-top-width", "0px")

  await harness.capture("code-blocks")
})
