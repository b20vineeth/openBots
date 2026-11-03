import { describe, expect, it } from "bun:test"
import { fitZoom, stepZoom, zoomLevel, ZOOM_MAX, ZOOM_MIN } from "./zoom"

describe("stepZoom", () => {
  it("moves one 10% step in each direction", () => {
    expect(stepZoom(1, "in")).toBe(1.1)
    expect(stepZoom(1, "out")).toBe(0.9)
    expect(stepZoom(0.8, "in")).toBe(0.9)
    expect(stepZoom(0.8, "out")).toBe(0.7)
  })

  it("resets to 100% from anywhere", () => {
    expect(stepZoom(0.5, "reset")).toBe(1)
    expect(stepZoom(1.5, "reset")).toBe(1)
    expect(stepZoom(1, "reset")).toBe(1)
  })

  it("holds at the ends of the range", () => {
    expect(stepZoom(ZOOM_MAX, "in")).toBe(ZOOM_MAX)
    expect(stepZoom(ZOOM_MIN, "out")).toBe(ZOOM_MIN)
  })

  it("moves a factor that sits between steps onto the ladder", () => {
    // A zoom Chromium kept from an older build, where the steps were 67% and 75%.
    expect(stepZoom(0.67, "in")).toBe(0.7)
    expect(stepZoom(0.67, "out")).toBe(0.6)
  })
})

describe("fitZoom", () => {
  it("keeps 100% when the page already fits", () => {
    expect(fitZoom(1000, 1000)).toBe(1)
    expect(fitZoom(1000, 640)).toBe(1)
    // A fluid layout measures its own viewport, which is the panel width at 100%.
    expect(fitZoom(620, 620)).toBe(1)
  })

  it("starts at 80% for a page that does not fit in a narrow panel", () => {
    // A 700px layout in a 620px panel needs 88%, so the first step below 100% is used.
    expect(fitZoom(620, 700)).toBe(0.8)
    expect(fitZoom(620, 760)).toBe(0.8)
  })

  it("steps lower while the layout still needs the room", () => {
    expect(fitZoom(600, 1200)).toBe(0.5)
    expect(fitZoom(900, 1200)).toBe(0.7)
    expect(fitZoom(1000, 1250)).toBe(0.8)
  })

  it("never shrinks past the 50% floor", () => {
    expect(fitZoom(500, 4000)).toBe(ZOOM_MIN)
    expect(fitZoom(500, 1000)).toBe(ZOOM_MIN)
  })

  it("never zooms a page in", () => {
    expect(fitZoom(1600, 800)).toBe(1)
  })

  it("ignores a document it cannot measure yet", () => {
    expect(fitZoom(600, 0)).toBe(1)
    expect(fitZoom(0, 600)).toBe(1)
    expect(fitZoom(Number.NaN, 600)).toBe(1)
  })
})

describe("zoomLevel", () => {
  it("rounds onto the ladder inside the offered range", () => {
    expect(zoomLevel(1.03)).toBe(1)
    expect(zoomLevel(0.44)).toBe(0.5)
    expect(zoomLevel(2)).toBe(1.5)
    expect(zoomLevel(1.26)).toBe(1.3)
  })
})
