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

  test("moves below the selection when the message header occupies the gap above", () => {
    const header = { top: 120, bottom: 142, left: 300, right: 900 }
    expect(
      quoteBox({ ...viewport, top: 146, bottom: 167, left: 500, width: 200, obstacles: [header] }),
    ).toEqual({
      left: 500 + 100 - QUOTE_BUTTON_WIDTH / 2,
      top: 167 + 8,
    })
  })

  test("moves below the selection when a message action toolbar occupies the gap above", () => {
    const actions = { top: 112, bottom: 150, left: 600, right: 740 }
    expect(
      quoteBox({ ...viewport, top: 152, bottom: 170, left: 500, width: 200, obstacles: [actions] }),
    ).toEqual({
      left: 500 + 100 - QUOTE_BUTTON_WIDTH / 2,
      top: 178,
    })
  })

  test("slides below the next message's header when every adjacent gap is blocked", () => {
    const header = { top: 120, bottom: 142, left: 0, right: 900 }
    const nextHeader = { top: 176, bottom: 198, left: 0, right: 900 }
    const box = quoteBox({
      ...viewport,
      top: 146,
      bottom: 167,
      left: 500,
      width: 200,
      obstacles: [header, nextHeader],
    })
    expect(box.top).toBe(203)
    expect(box.top).toBeGreaterThanOrEqual(nextHeader.bottom + 2)
  })

  test("keeps the gap above when the obstacle is elsewhere", () => {
    const unrelated = { top: 40, bottom: 60, left: 0, right: 400 }
    expect(
      quoteBox({ ...viewport, top: 400, bottom: 420, left: 500, width: 200, obstacles: [unrelated] }).top,
    ).toBe(400 - QUOTE_BUTTON_HEIGHT - 8)
  })

  test("clamps against the measured control size instead of the fallback", () => {
    expect(
      quoteBox({ ...viewport, top: 400, bottom: 420, left: 1270, width: 10, buttonWidth: 96 }).left,
    ).toBe(viewport.viewportWidth - 96 - 8)
    expect(quoteBox({ ...viewport, top: 400, bottom: 420, left: 500, width: 10, buttonHeight: 46 }).top).toBe(
      400 - 46 - 8,
    )
  })
})
