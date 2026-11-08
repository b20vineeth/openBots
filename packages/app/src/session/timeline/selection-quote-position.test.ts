import { describe, expect, test } from "bun:test"
import { QUOTE_BUTTON_HEIGHT, QUOTE_BUTTON_WIDTH, quoteBox } from "./selection-quote-position"

const viewport = { viewportWidth: 1280, viewportHeight: 720 }

describe("selection quote placement", () => {
  test("sits above the selection, centred on it", () => {
    expect(quoteBox({ ...viewport, top: 400, bottom: 420, left: 500, width: 200 })).toEqual({
      left: 500 + 100 - QUOTE_BUTTON_WIDTH / 2,
      top: 400 - QUOTE_BUTTON_HEIGHT - 8,
    })
  })

  test("flips below when the selection is near the top of the viewport", () => {
    expect(quoteBox({ ...viewport, top: 6, bottom: 24, left: 100, width: 80 })).toEqual({
      left: 100 + 40 - QUOTE_BUTTON_WIDTH / 2,
      top: 32,
    })
  })

  test("stays inside the viewport at both horizontal edges", () => {
    expect(quoteBox({ ...viewport, top: 400, bottom: 420, left: 0, width: 10 }).left).toBe(8)
    expect(quoteBox({ ...viewport, top: 400, bottom: 420, left: 1270, width: 10 }).left).toBe(
      viewport.viewportWidth - QUOTE_BUTTON_WIDTH - 8,
    )
  })

  test("never returns a negative position in a narrow viewport", () => {
    const box = quoteBox({ top: 2, bottom: 8, left: 2, width: 4, viewportWidth: 320, viewportHeight: 200 })
    expect(box.left).toBeGreaterThanOrEqual(8)
    expect(box.top).toBeGreaterThanOrEqual(8)
  })
})
