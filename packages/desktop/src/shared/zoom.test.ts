import { describe, expect, test } from "bun:test"
import { ZOOM_STEP, clampZoom, stepZoom } from "./zoom"

describe("application zoom", () => {
  test("steps by 5% and stops at the 80-120% bounds", () => {
    expect(ZOOM_STEP).toBe(0.05)
    expect(stepZoom(1, "in")).toBe(1.05)
    expect(stepZoom(1.1, "in")).toBe(1.15)
    expect(stepZoom(1, "out")).toBe(0.95)
    expect(stepZoom(1.2, "in")).toBe(1.2)
    expect(stepZoom(0.8, "out")).toBe(0.8)
  })

  test("clamps out-of-range and invalid factors", () => {
    expect(clampZoom(0.2)).toBe(0.8)
    expect(clampZoom(10)).toBe(1.2)
    expect(clampZoom(1.03)).toBe(1.03)
    expect(clampZoom(Number.NaN)).toBe(1)
  })
})
