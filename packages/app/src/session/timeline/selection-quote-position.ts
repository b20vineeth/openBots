export const QUOTE_BUTTON_WIDTH = 80

export const QUOTE_BUTTON_HEIGHT = 34

const GAP = 8

const EDGE = 8

const CLEARANCE = 2

const SCAN_STEP = 4

const SCAN_LIMIT = 160

type Rect = {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

const intersects = (a: Rect, b: Rect) =>
  a.left < b.right + CLEARANCE &&
  a.right > b.left - CLEARANCE &&
  a.top < b.bottom + CLEARANCE &&
  a.bottom > b.top - CLEARANCE

const overlapArea = (a: Rect, b: Rect) => {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)

  if (width <= 0 || height <= 0) return 0

  return width * height
}

/**
 * Places the floating quote control beside the selection without covering it, the message header,
 * or a message action toolbar.
 *
 * The control prefers the gap above the selection, then the gap below it. When both are blocked it
 * slides past the blocking chrome, and only when nothing is clear within reach does it fall back to
 * the least obstructed side. The box always stays inside the viewport.
 */
export function quoteBox(input: {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly width: number
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly buttonWidth?: number
  readonly buttonHeight?: number
  readonly obstacles?: readonly Rect[]
}): { readonly left: number; readonly top: number } {
  const width = input.buttonWidth ?? QUOTE_BUTTON_WIDTH
  const height = input.buttonHeight ?? QUOTE_BUTTON_HEIGHT
  const obstacles = input.obstacles ?? []
  const left = Math.min(
    Math.max(EDGE, input.left + input.width / 2 - width / 2),
    Math.max(EDGE, input.viewportWidth - width - EDGE),
  )
  const boxAt = (top: number): Rect => ({ top, bottom: top + height, left, right: left + width })
  const fits = (top: number) => top >= EDGE && top + height <= input.viewportHeight - EDGE
  const clear = (top: number) => {
    const box = boxAt(top)

    return !obstacles.some((obstacle) => intersects(box, obstacle))
  }
  const above = input.top - height - GAP
  const below = input.bottom + GAP

  if (fits(above) && clear(above)) return { left, top: above }
  if (fits(below) && clear(below)) return { left, top: below }

  // Both gaps are blocked, usually by the author line above and the next message's chrome below.
  // Slide toward the nearest clear gap instead of covering either one.
  const scan = (start: number, direction: 1 | -1) => {
    for (let offset = SCAN_STEP; offset <= SCAN_LIMIT; offset += SCAN_STEP) {
      const candidate = start + direction * offset

      if (fits(candidate) && clear(candidate)) return candidate
    }
  }
  const belowClear = scan(below, 1)

  if (belowClear !== undefined) return { left, top: belowClear }

  const aboveClear = scan(above, -1)

  if (aboveClear !== undefined) return { left, top: aboveClear }

  // No gap is fully clear within reach: keep the control outside the selection when the viewport
  // allows it, and prefer the side that hides the least of the message.
  const candidates = [above, below].filter(fits)

  if (candidates.length > 0) {
    const leastObstructed = candidates.reduce((best, candidate) => {
      const current = obstacles.reduce((sum, obstacle) => sum + overlapArea(boxAt(candidate), obstacle), 0)
      const chosen = obstacles.reduce((sum, obstacle) => sum + overlapArea(boxAt(best), obstacle), 0)

      return current < chosen ? candidate : best
    })

    return { left, top: leastObstructed }
  }

  return {
    left,
    top: Math.min(
      Math.max(EDGE, above >= EDGE ? above : below),
      Math.max(EDGE, input.viewportHeight - height - EDGE),
    ),
  }
}
