import { expect, test } from "@playwright/test"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * A context group may collect refs that render nothing. It must never fall back to a standalone
 * "Updates" card, and it must never leave an empty assistant container behind: the turn should show
 * the compact Working indicator while the model runs and then the real response.
 */

const provider = createProviderFixture()
let harness: ReturnType<typeof createQuoteHarness>
const project = "Empty Updates"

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

test("assistant turns never render a standalone Updates card", async () => {
  const session = await harness.ask(project, "Create a Java 17 Employee REST API with CRUD operations")
  await expect
    .poll(async () =>
      (await harness.messages(session)).some(
        (message) => message.type === "assistant" && (message.text ?? "").trim().length > 0,
      ),
    )
    .toBe(true)

  const shell = harness.page!
  await expect(shell.locator('[data-component="context-tool-group-trigger"][aria-label="Updates"]')).toHaveCount(0)
  await expect(shell.getByText("Updates", { exact: true })).toHaveCount(0)

  // No blank assistant card survives the turn, and the response itself is visible.
  const empty = await shell.evaluate(
    () =>
      [...document.querySelectorAll('[data-slot="session-turn-assistant-content"]')].filter(
        (element) => (element.textContent ?? "").trim().length === 0,
      ).length,
  )
  expect(empty, "empty assistant containers").toBe(0)
  await expect(shell.locator('[data-component="text-part"]').first()).toBeVisible()
  await expect(shell.locator('[data-component="session-working"]')).toHaveCount(0)

  await harness.capture("no-empty-updates")
})
