import { expect, test } from "@playwright/test"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * The question rail is a minimal navigation surface over the open conversation: one short horizontal
 * line per user turn, a constant gap between targets, a single hover tooltip, and click-to-jump that
 * never duplicates the Conversation Navigation popup (no counter, no export, no assistant markers).
 *
 * The geometry assertions read the packaged Electron renderer, so a layout regression that brings
 * back a container, circles, or a wider pitch fails here instead of only being visible by eye.
 */

const provider = createProviderFixture()
let harness: ReturnType<typeof createQuoteHarness>
const project = "Question Rail"

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider)
  await harness.launch()
  await harness.createProjectAt(project, `${harness.backend.home}/projects/question-rail`)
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

/** Everything the layout contract needs, measured in the live renderer. */
async function geometry() {
  const rail = harness.page!.locator('[data-component="question-rail"]')
  await expect(rail).toBeVisible()
  // The active turn is resolved after the first animation frame, so measuring before it exists would
  // read the inactive width of every marker instead of what the reader sees.
  await expect(rail.locator(".question-rail-marker[data-active]")).toHaveCount(1)

  return rail.evaluate((element) => {
    const markers = element.querySelector<HTMLElement>('[data-slot="question-rail-markers"]')!
    const points = [...element.querySelectorAll<HTMLElement>(".question-rail-marker")]
    const host = element.parentElement as HTMLElement
    const railBox = element.getBoundingClientRect()
    const hostBox = host.getBoundingClientRect()
    const markersBox = markers.getBoundingClientRect()
    const style = getComputedStyle(markers)
    const rects = points.map((point) => point.getBoundingClientRect())
    const ticks = points.map((point) => point.querySelector<HTMLElement>(".question-rail-tick")!.getBoundingClientRect())
    const active = points.findIndex((point) => point.hasAttribute("data-active"))
    const tickColor = (index: number) =>
      index < 0 ? "" : getComputedStyle(points[index]!.querySelector<HTMLElement>(".question-rail-tick")!).backgroundColor

    return {
      gap: style.gap,
      padding: style.padding,
      border: style.borderTopWidth,
      radius: style.borderRadius,
      background: style.backgroundColor,
      shadow: style.boxShadow,
      pointSize: rects.map((rect) => [Math.round(rect.width), Math.round(rect.height)] as const),
      tickSize: ticks.map((rect) => [Math.round(rect.width), Math.round(rect.height)] as const),
      // Edge-to-edge distance between consecutive targets.
      steps: rects.slice(1).map((rect, index) => Math.round(rect.top - rects[index]!.bottom)),
      rightInset: Math.round(hostBox.right - railBox.right),
      // Measured on an inactive line: the active line is wider and reaches 2px further out.
      barMargin: Math.round(
        hostBox.right - Math.max(...ticks.filter((_, index) => index !== active).map((rect) => rect.right)),
      ),
      // The gutter keeps the rail clear of every message row, including right-aligned bubbles.
      contentRight: Math.max(...[...host.querySelectorAll<HTMLElement>("[data-message-id]")].map((row) => row.getBoundingClientRect().right)),
      barLeft: Math.min(...ticks.map((rect) => rect.left)),
      centreOffset: Math.round((markersBox.top + markersBox.bottom) / 2 - (hostBox.top + hostBox.bottom) / 2),
      activeIndex: active,
      activeColor: tickColor(active),
      inactiveColor: tickColor(points.findIndex((_, index) => index !== active)),
    }
  })
}

test("rail groups the points in a compact floating column", async () => {
  const rail = harness.page!.locator('[data-component="question-rail"]')
  await expect(rail.locator(".question-rail-marker")).toHaveCount(2)

  // No counter, download control, or assistant marker.
  await expect(rail.locator('[data-slot="conversation-nav-count"]')).toHaveCount(0)
  await expect(rail.getByRole("button", { name: /download|export/i })).toHaveCount(0)

  const layout = await geometry()
  expect(layout.gap, "target gap").toBe("4px")
  expect(layout.border, "no container border").toBe("0px")
  expect(layout.background, "no container fill").toBe("rgba(0, 0, 0, 0)")
  expect(layout.shadow, "no container shadow").toBe("none")
  expect(Number.parseFloat(layout.radius), "no pill radius").toBe(0)
  expect(layout.pointSize, "every target is 28x12").toEqual([
    [28, 12],
    [28, 12],
  ])
  expect(layout.activeIndex, "one turn is marked as current").toBeGreaterThanOrEqual(0)
  expect(layout.tickSize[layout.activeIndex], "the active line is 12px by 2px").toEqual([12, 2])
  expect(
    layout.tickSize.filter((_, index) => index !== layout.activeIndex),
    "every other line is 8px by 2px",
  ).toEqual([[8, 2]])
  expect(layout.steps, "targets sit 4px apart for a 16px pitch").toEqual([4])
  expect(layout.barMargin, "the lines end 12px from the conversation edge").toBe(12)
  expect(layout.barLeft, "the rail never overlaps a message row").toBeGreaterThanOrEqual(layout.contentRight)
  expect(Math.abs(layout.centreOffset), "rail is vertically centred").toBeLessThanOrEqual(2)
  expect(layout.activeColor, "active line avoids the brand red").not.toBe("rgb(220, 38, 38)")
  expect(layout.activeColor, "active line differs from the inactive tone").not.toBe(layout.inactiveColor)

  await harness.capture("question-rail-compact-light")
})

test("hover shows a compact preview to the left of the point", async () => {
  const rail = harness.page!.locator('[data-component="question-rail"]')
  const markers = rail.locator(".question-rail-marker")
  await markers.nth(1).hover()

  const tooltip = rail.locator('[data-slot="question-rail-tooltip"]')
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText("Q2 · Add validation")
  await expect(tooltip).toContainText("Question 2 of 2")
  await expect(rail.locator('[data-slot="question-rail-tooltip"]')).toHaveCount(1)

  const bubble = await tooltip.boundingBox()
  const point = await markers.nth(1).boundingBox()
  expect(bubble!.width, "tooltip width").toBeLessThanOrEqual(240)
  expect(bubble!.x + bubble!.width, "tooltip opens left of the point").toBeLessThanOrEqual(point!.x)
  expect(bubble!.y, "tooltip stays inside the window").toBeGreaterThanOrEqual(0)
  expect(bubble!.y + bubble!.height).toBeLessThanOrEqual(await harness.page!.evaluate(() => window.innerHeight))

  await harness.capture("question-rail-hover")
  await harness.page!.keyboard.press("Escape")
  await expect(tooltip).toBeHidden()
})

test("the rail keeps its geometry in dark theme", async () => {
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()

  const layout = await geometry()
  expect(layout.gap).toBe("4px")
  expect(layout.steps).toEqual([4])
  expect(layout.rightInset).toBe(2)
  expect(layout.border).toBe("0px")
  expect(layout.shadow).toBe("none")
  expect(layout.activeColor).not.toBe("rgb(220, 38, 38)")
  expect(layout.activeColor).not.toBe(layout.inactiveColor)

  const rail = harness.page!.locator('[data-component="question-rail"]')
  await rail.locator(".question-rail-marker").nth(1).hover()
  await harness.capture("question-rail-compact-dark")

  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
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

  await expect(rail.locator(".question-rail-marker[data-active]")).toHaveCount(1)
  await harness.capture("question-rail-jump")
})
