import { describe, expect, test } from "bun:test"
import { positionConversationNav } from "../src/timeline/conversation-nav-position"

const anchor = { top: 40, bottom: 68, left: 900, right: 930 }
const panel = { width: 340, height: 300 }
const viewport = { width: 1200, height: 800 }

describe("positionConversationNav", () => {
  test("opens below the trigger, right-aligned, when it fits", () => {
    expect(positionConversationNav({ anchor, panel, viewport })).toEqual({
      top: 74,
      left: 590,
      maxHeight: 718,
    })
  })

  test("flips above the trigger when there is more room above", () => {
    const nearBottom = { top: 700, bottom: 728, left: 900, right: 930 }
    const placement = positionConversationNav({ anchor: nearBottom, panel, viewport })

    expect(placement.top).toBe(394)
    expect(placement.maxHeight).toBe(686)
  })

  test("clamps to the viewport edges instead of overflowing", () => {
    const farRight = { top: 40, bottom: 68, left: 1150, right: 1199 }
    const placement = positionConversationNav({ anchor: farRight, panel, viewport })

    expect(placement.left).toBe(852)
    expect(placement.left + panel.width).toBeLessThanOrEqual(viewport.width - 8)
  })

  test("right-aligns a header tool in the right quarter to the window edge", () => {
    const tool = { top: 40, bottom: 68, left: 1030, right: 1062 }
    const placement = positionConversationNav({ anchor: tool, panel, viewport: { width: 1280, height: 800 } })

    expect(placement.left).toBe(932)
  })

  test("clamps an anchor that overflows the viewport", () => {
    const overflowing = { top: 40, bottom: 68, left: 1300, right: 1354 }
    const placement = positionConversationNav({ anchor: overflowing, panel, viewport })

    expect(placement.left + panel.width).toBeLessThanOrEqual(viewport.width - 8)
  })

  test("keeps a narrow window usable and shrinks the panel height", () => {
    const placement = positionConversationNav({
      anchor: { top: 40, bottom: 68, left: 300, right: 360 },
      panel,
      viewport: { width: 360, height: 300 },
    })

    expect(placement.left).toBe(12)
    expect(placement.maxHeight).toBeLessThan(panel.height)
    expect(placement.top).toBeGreaterThanOrEqual(8)
  })
})
