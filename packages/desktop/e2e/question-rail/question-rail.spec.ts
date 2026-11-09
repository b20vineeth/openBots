import { expect, test } from "@playwright/test"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * The question rail is a compact floating navigation surface over the open conversation: one marker
 * per user turn, a tight constant gap between points, a single hover tooltip, and click-to-jump that
 * never duplicates the Conversation Navigation popup (no counter, no export, no assistant markers).
 *
 * The geometry assertions read the packaged Electron renderer, so a layout regression that spreads
 * the points across the conversation height fails here instead of only being visible by eye.
 */

const provider = createProviderFixture()
let harness: ReturnType<typeof createQuoteHarness>
const project = "Question Rail"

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

/** Everything the layout contract needs, measured in the live renderer. */
async function geometry() {
  const rail = harness.page!.locator('[data-component="question-rail"]')
  await expect(rail).toBeVisible()

  return rail.evaluate((element) => {
    const markers = element.querySelector<HTMLElement>('[data-slot="question-rail-markers"]')!
    const points = [...element.querySelectorAll<HTMLElement>(".question-rail-marker")]
    const host = element.parentElement as HTMLElement
    const railBox = element.getBoundingClientRect()
    const hostBox = host.getBoundingClientRect()
    const markersBox = markers.getBoundingClientRect()
    const style = getComputedStyle(markers)
    const rects = points.map((point) => point.getBoundingClientRect())
    const active = markers.querySelector<HTMLElement>(".question-rail-marker[data-active] .question-rail-tick")

    return {
      gap: style.gap,
      padding: style.padding,
      radius: style.borderRadius,
      pointSize: rects.map((rect) => [Math.round(rect.width), Math.round(rect.height)] as const),
      // Edge-to-edge distance between consecutive points.
      steps: rects.slice(1).map((rect, index) => Math.round(rect.top - rects[index]!.bottom)),
      rightInset: Math.round(hostBox.right - railBox.right),
      centreOffset: Math.round((markersBox.top + markersBox.bottom) / 2 - (hostBox.top + hostBox.bottom) / 2),
      activeColor: active === null ? "" : getComputedStyle(active).backgroundColor,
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
  expect(layout.gap, "marker gap").toBe("8px")
  expect(layout.padding, "container padding").toBe("10px")
  expect(Number.parseFloat(layout.radius), "container radius").toBeGreaterThan(8)
  expect(layout.pointSize, "every point is 8x8").toEqual([
    [8, 8],
    [8, 8],
  ])
  expect(layout.steps, "point spacing is exactly 8px").toEqual([8])
  expect(layout.rightInset, "rail sits 12px from the conversation edge").toBe(12)
  expect(Math.abs(layout.centreOffset), "rail is vertically centred").toBeLessThanOrEqual(2)
  expect(layout.activeColor, "active point uses OpenBots red").toBe("rgb(220, 38, 38)")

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
  expect(layout.gap).toBe("8px")
  expect(layout.steps).toEqual([8])
  expect(layout.rightInset).toBe(12)
  expect(layout.activeColor).toBe("rgb(220, 38, 38)")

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
