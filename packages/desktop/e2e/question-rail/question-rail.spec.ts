import { expect, test } from "@playwright/test"
import path from "node:path"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * The question rail is a slim navigation surface over the open conversation: one marker per user
 * turn, a single hover tooltip, and click-to-jump that never duplicates the Conversation Navigation
 * popup (no counter, no export, no assistant markers).
 */

const provider = createProviderFixture()
let harness: ReturnType<typeof createQuoteHarness>
const project = "Question Rail"
const evidence = path.join(import.meta.dirname, "artifacts")

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider)
  await harness.launch()
  await harness.createProject(project)
  const session = await harness.ask(project, "Create a Java 17 Employee REST API with CRUD operations")
  await harness.type("Add validation to the Employee API endpoints")
  await harness.send()
  await expect
    .poll(async () =>
      (await harness.messages(session)).some(
        (message) => message.type === "user" && message.text === "Add validation to the Employee API endpoints",
      ),
    )
    .toBe(true)
})

test.afterAll(async () => {
  await harness.close()
  provider.stop()
})

test("rail shows one marker per question with a single hover tooltip", async () => {
  const rail = harness.page!.locator('[data-component="question-rail"]')
  await expect(rail).toBeVisible()

  const markers = rail.locator(".question-rail-marker")
  await expect(markers).toHaveCount(2)

  // No counter, download control, or assistant marker.
  await expect(rail.locator('[data-slot="conversation-nav-count"]')).toHaveCount(0)
  await expect(rail.getByRole("button", { name: /download|export/i })).toHaveCount(0)

  await markers.nth(1).hover()
  const tooltip = rail.locator('[data-slot="question-rail-tooltip"]')
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText("Q2 · Add validation")
  await expect(tooltip).toContainText("Question 2 of 2")
  await expect(rail.locator('[data-slot="question-rail-tooltip"]')).toHaveCount(1)

  await harness.page!.screenshot({ path: path.join(evidence, "question-rail-hover.png") })

  await harness.page!.keyboard.press("Escape")
  await expect(tooltip).toBeHidden()
})

test("clicking a marker reveals its user turn", async () => {
  const rail = harness.page!.locator('[data-component="question-rail"]')
  await rail.locator(".question-rail-marker").first().click()

  await expect
    .poll(async () => {
      const box = await harness.page!.locator('[data-component="user-message"]').first().boundingBox()
      return box ? box.y : -1
    })
    .toBeLessThan(600)

  await expect(rail.locator('.question-rail-marker[data-active]')).toHaveCount(1)
  await harness.page!.screenshot({ path: path.join(evidence, "question-rail-jump.png") })
})
