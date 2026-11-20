import { expect, test } from "@playwright/test"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * Long conversations keep the same minimal rail: the marker column stops growing at the available
 * height and scrolls internally, while every target keeps its 20x14 hit area, its 8x2 line and the
 * constant gap. Nothing is compressed until the turns would be hard to select.
 */

const provider = createProviderFixture()
let harness: ReturnType<typeof createQuoteHarness>
let session: string
const project = "Question Rail Long"

test.describe.configure({ mode: "serial" })
test.setTimeout(1_800_000)

async function ask(text: string) {
  await harness.type(text)
  await harness.send()
  await expect
    .poll(
      async () =>
        (await harness.messages(session)).some((message) => message.type === "user" && message.text === text),
      { timeout: 180_000 },
    )
    .toBe(true)
}

async function layout() {
  const rail = harness.page!.locator('[data-component="question-rail"]')
  await expect(rail).toBeVisible()
  return rail.evaluate((element) => {
    const markers = element.querySelector<HTMLElement>('[data-slot="question-rail-markers"]')!
    const points = [...element.querySelectorAll<HTMLElement>(".question-rail-marker")]
    const host = element.parentElement as HTMLElement
    const railBox = element.getBoundingClientRect()
    const hostBox = host.getBoundingClientRect()
    const markersBox = markers.getBoundingClientRect()
    const rects = points.map((point) => point.getBoundingClientRect())

    return {
      count: points.length,
      gap: getComputedStyle(markers).gap,
      sizes: [...new Set(rects.map((rect) => `${Math.round(rect.width)}x${Math.round(rect.height)}`))],
      ticks: [
        ...new Set(
          points.map((point) => {
            const tick = point.querySelector<HTMLElement>(".question-rail-tick")!.getBoundingClientRect()
            return `${Math.round(tick.width)}x${Math.round(tick.height)}`
          }),
        ),
      ],
      steps: [...new Set(rects.slice(1).map((rect, index) => Math.round(rect.top - rects[index]!.bottom)))],
      scrolls: markers.scrollHeight > markers.clientHeight + 1,
      withinHost: markersBox.height <= hostBox.height + 1,
      rightInset: Math.round(hostBox.right - railBox.right),
      centreOffset: Math.round((markersBox.top + markersBox.bottom) / 2 - (hostBox.top + hostBox.bottom) / 2),
    }
  })
}

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider)
  await harness.launch()
  await harness.createProjectAt(project, `${harness.backend.home}/projects/question-rail-long`)
  session = await harness.ask(project, "Question 1: outline the employee API")
  for (let index = 2; index <= 20; index++) await ask(`Question ${index}: extend the employee API`)
})

test.afterAll(async () => {
  await harness.close()
  provider.stop()
})

test("twenty questions keep every target and line at the minimal size", async () => {
  const rail = harness.page!.locator('[data-component="question-rail"]')
  await expect(rail.locator(".question-rail-marker")).toHaveCount(20)

  const measured = await layout()
  expect(measured.count).toBe(20)
  expect(measured.gap).toBe("4px")
  expect(measured.sizes).toEqual(["28x12"])
  // The active line is the only one wider than the inactive 8px default.
  expect(measured.ticks.sort()).toEqual(["12x2", "8x2"])
  expect(measured.steps).toEqual([4])
  expect(measured.rightInset).toBe(2)
  expect(measured.withinHost).toBe(true)
  expect(measured.scrolls, "20 points still fit without scrolling").toBe(false)
  expect(Math.abs(measured.centreOffset)).toBeLessThanOrEqual(2)

  await harness.capture("question-rail-20-light")
})

test("one hundred questions scroll inside the rail without compressing points", async () => {
  for (let index = 21; index <= 100; index++) await ask(`Question ${index}: extend the employee API`)

  const rail = harness.page!.locator('[data-component="question-rail"]')
  await expect(rail.locator(".question-rail-marker")).toHaveCount(100)

  const measured = await layout()
  expect(measured.count).toBe(100)
  expect(measured.gap).toBe("4px")
  expect(measured.sizes).toEqual(["28x12"])
  expect(measured.steps).toEqual([4])
  expect(measured.rightInset).toBe(2)
  expect(measured.withinHost, "the rail never outgrows the conversation area").toBe(true)
  expect(measured.scrolls, "the rail scrolls instead of compressing").toBe(true)

  // The active point is scrolled into view rather than left outside the visible column.
  const visible = await rail.evaluate((element) => {
    const markers = element.querySelector<HTMLElement>('[data-slot="question-rail-markers"]')!
    const active = markers.querySelector<HTMLElement>(".question-rail-marker[data-active]")
    if (active === null) return null
    const view = markers.getBoundingClientRect()
    const box = active.getBoundingClientRect()
    return { inside: box.top >= view.top - 1 && box.bottom <= view.bottom + 1, offset: markers.scrollTop }
  })
  expect(visible).not.toBeNull()
  expect(visible!.inside, "the active point stays visible").toBe(true)
  expect(visible!.offset, "the rail scrolled to reach it").toBeGreaterThan(0)

  await harness.capture("question-rail-100-light")

  // Every point is still reachable: the last one jumps to the final question.
  const last = rail.locator(".question-rail-marker").last()
  await last.scrollIntoViewIfNeeded()
  await last.click()
  await expect(rail.locator(".question-rail-marker[data-active]")).toHaveCount(1)
  await harness.capture("question-rail-100-jump")
})
