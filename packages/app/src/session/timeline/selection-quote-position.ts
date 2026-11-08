export const QUOTE_BUTTON_WIDTH = 112
export const QUOTE_BUTTON_HEIGHT = 32
const GAP = 8
const EDGE = 8

/**
 * Places the floating quote control above the selection, centred on it, and moves it below when
 * there is no room above. The box always stays inside the viewport.
 */
export function quoteBox(input: {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly width: number
  readonly viewportWidth: number
  readonly viewportHeight: number
}): { readonly left: number; readonly top: number } {
  const centre = input.left + input.width / 2
  const left = Math.min(
    Math.max(EDGE, centre - QUOTE_BUTTON_WIDTH / 2),
    Math.max(EDGE, input.viewportWidth - QUOTE_BUTTON_WIDTH - EDGE),
  )
  const above = input.top - QUOTE_BUTTON_HEIGHT - GAP
  const below = input.bottom + GAP
  const top =
    above >= EDGE
      ? above
      : Math.min(below, Math.max(EDGE, input.viewportHeight - QUOTE_BUTTON_HEIGHT - EDGE))
  return { left, top }
}
