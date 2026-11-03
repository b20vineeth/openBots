/**
 * The zoom levels the browser offers, from 50% to 150% in 10% steps, and the automatic fit that
 * chooses one of them for a page. Electron-free so it stays unit-testable under Bun.
 */

export const ZOOM_MIN = 0.5

export const ZOOM_MAX = 1.5

/** The 10% steps between the narrowest and widest zoom. */
const steps = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5]

/** What a zoom control asks for: a step, 100%, or the automatic fit. */
export type ZoomAction = "in" | "out" | "reset" | "auto"

/** The nearest step to a factor, so a stored or rounded value still lands on the ladder. */
export function zoomLevel(factor: number) {
  const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, factor))

  return steps.reduce((best, step) => (Math.abs(step - clamped) < Math.abs(best - clamped) ? step : best), steps[0])
}

/**
 * The next zoom in the asked direction, or 100% for a reset.
 *
 * A factor that sits between steps, such as one Chromium kept from an older build, still moves to the
 * next step rather than staying put, and the ends of the range hold.
 *
 * @param current - The page's factor, 1 at 100%.
 * @param direction - Which way to move.
 */
export function stepZoom(current: number, direction: "in" | "out" | "reset") {
  if (direction === "reset") return 1

  const step =
    direction === "in" ? steps.find((value) => value > current + 0.001) : steps.findLast((value) => value < current - 0.001)

  return step ?? zoomLevel(current)
}

/**
 * The zoom at which a page fits the space the browser gives it.
 *
 * The automatic fit only ever zooms out: a page that already fits keeps 100%, so a wide panel never
 * blows a narrow design up. A page that does not fit starts at 80%, the first step below 100%, and
 * goes lower only while its layout still needs more room. A layout wider than the 50% floor keeps
 * horizontal scrolling rather than shrinking into unreadable text.
 *
 * @param available - The width in CSS px the panel gives the page at 100%.
 * @param content - The width in CSS px the page's layout needs at 100%.
 */
export function fitZoom(available: number, content: number) {
  // A page with no document, or one the host has not laid out yet, has nothing to measure.
  if (!(available > 0) || !(content > 0)) return 1
  // The page's own scrollbar and rounding can leave a pixel of overflow that is not a layout problem.
  if (content <= available + 1) return 1

  const needed = Math.floor((available / content) * 10 + 1e-6) / 10

  return Math.min(0.8, Math.max(ZOOM_MIN, needed))
}
