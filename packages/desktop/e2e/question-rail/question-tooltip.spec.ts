import { expect, test } from "@playwright/test"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * The rail owns exactly one tooltip, and only an intentional hover or keyboard focus opens it.
 * An active point, a scroll, a click or a restored conversation must never leave it on screen.
 */

const provider = createProviderFixture()
let harness: QuoteHarness
const project = "Question Tooltip"
let firstSession = ""

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider)
  await harness.launch()
  await harness.createProject(project)
  firstSession = await harness.ask(project, "Create a payment API")
  await harness.type("Add request validation to the payment API")
  await harness.send()
  await expect
    .poll(async () =>
      (await harness.messages(firstSession)).some(
        (message) => message.type === "user" && message.text === "Add request validation to the payment API",
      ),
    )
    .toBe(true)
})

test.afterAll(async () => {
  await harness.close()
  provider.stop()
})

const page = () => harness.page!
const rail = () => page().locator('[data-component="question-rail"]')
const tooltip = () => rail().locator('[data-slot="question-rail-tooltip"]')
const markers = () => rail().locator(".question-rail-marker")
const away = () => page().mouse.move(6, 6)

test("the tooltip is hidden until a point is hovered, and closes when the pointer leaves", async () => {
  await expect(markers()).toHaveCount(2)
  await expect(tooltip()).toHaveCount(0)

  await markers().nth(1).hover()
  await expect(tooltip()).toHaveCount(1)
  await expect(tooltip()).toContainText("Question 2 of 2")

  await away()
  await expect(tooltip()).toHaveCount(0)

  await markers().nth(0).hover()
  await expect(tooltip()).toHaveCount(1)
  await expect(tooltip()).toContainText("Question 1 of 2")

  await away()
  await expect(tooltip()).toHaveCount(0)
})

test("scrolling, keyboard focus, Escape and click control the same single tooltip", async () => {
  await away()
  await expect(tooltip()).toHaveCount(0)

  // Scrolling the conversation never opens a preview on its own.
  await page().mouse.move(600, 400)
  await page().mouse.wheel(0, 600)
  await page().waitForTimeout(200)
  await expect(tooltip()).toHaveCount(0)

  const first = markers().nth(0)
  await first.focus()
  await expect(tooltip()).toHaveCount(1)
  await expect(tooltip()).toContainText("Question 1 of 2")

  await page().keyboard.press("Escape")
  await expect(tooltip()).toHaveCount(0)

  // Arrow keys move the focused point and open its preview.
  await page().keyboard.press("ArrowDown")
  await expect(tooltip()).toHaveCount(1)
  await expect(tooltip()).toContainText("Question 2 of 2")

  // Leaving the rail closes it.
  await page().locator('[data-component="composer-editor"]').click()
  await expect(tooltip()).toHaveCount(0)

  // Jumping with a click navigates and closes the preview.
  await markers().nth(1).click()
  await expect(tooltip()).toHaveCount(0)
})

test("a different conversation starts with no tooltip and its own questions", async () => {
  await markers().nth(0).hover()
  await expect(tooltip()).toHaveCount(1)

  const other = await harness.ask(project, "Explain the payment retry policy")
  await expect(markers()).toHaveCount(1)
  await expect(tooltip()).toHaveCount(0)

  await markers().nth(0).hover()
  await expect(tooltip()).toContainText("Question 1 of 1")
  await away()
  await expect(tooltip()).toHaveCount(0)

  await harness.openConversation(await harness.title(firstSession))
  await away()
  await expect(tooltip()).toHaveCount(0)
  await expect(markers()).toHaveCount(2)
  await harness.capture("question-tooltip-hidden")
  expect(other.length).toBeGreaterThan(0)
})
