// Display preferences are stored as whole pixels/percent so the stored value, the
// slider, and the platform zoom factor always agree.

export const CHAT_FONT_SIZE = { min: 11, max: 14, step: 1, default: 13 } as const

export const MENU_FONT_SIZE = { min: 11, max: 15, step: 1, default: 13 } as const

export const APP_ZOOM = { min: 80, max: 120, step: 5, default: 100 } as const

function clamp(value: number, range: { min: number; max: number }) {
  if (!Number.isFinite(value)) return range.min

  return Math.min(range.max, Math.max(range.min, Math.round(value)))
}

export function clampChatFontSize(value: number) {
  return clamp(value, CHAT_FONT_SIZE)
}

export function clampMenuFontSize(value: number) {
  return clamp(value, MENU_FONT_SIZE)
}

function snapPercent(value: number) {
  return Math.round(value / APP_ZOOM.step) * APP_ZOOM.step
}

export function clampZoomPercent(value: number) {
  if (!Number.isFinite(value)) return APP_ZOOM.default

  return Math.min(APP_ZOOM.max, Math.max(APP_ZOOM.min, snapPercent(value)))
}

/** Electron zoom factor (0.8 - 1.2) for a stored zoom percentage. */
export function zoomFactor(percent: number) {
  return clampZoomPercent(percent) / 100
}

/** Stored zoom percentage for an Electron zoom factor reported by the platform. */
export function zoomPercent(factor: number) {
  return clampZoomPercent(factor * 100)
}
