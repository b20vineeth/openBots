/** The application zoom range and step used by the native menu, the renderer, and IPC. */
export const ZOOM_MIN = 0.8

export const ZOOM_MAX = 1.2

export const ZOOM_STEP = 0.05

export function clampZoom(value: number) {
  if (!Number.isFinite(value)) return 1

  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100))
}

export function stepZoom(value: number, direction: "in" | "out") {
  return clampZoom(clampZoom(value) + (direction === "in" ? ZOOM_STEP : -ZOOM_STEP))
}
