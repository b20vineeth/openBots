import { nativeTheme } from "electron"
import { BACKGROUND_COLOR_KEY } from "../storage/keys"
import { getStore } from "../storage/store"

// OpenBots Editor canonical canvas backgrounds:
// Light: #f7f8fc
// Dark: #101118
export const OPENBOTS_LIGHT_BACKGROUND = "#f7f8fc"
export const OPENBOTS_DARK_BACKGROUND = "#101118"

// Match the renderer's 36px titlebar plus its former 8px content inset.
export const titlebarHeight = 44

export function tone() {
  return nativeTheme.shouldUseDarkColors ? "dark" : "light"
}

// The colour the renderer reported on its last run, or the default OpenBots background for the system tone,
// so a window shown before the renderer paints already has the right background.
export function storedBackgroundColor() {
  const stored = getStore().get(BACKGROUND_COLOR_KEY)

  if (typeof stored === "string") return stored
  const dark = tone() === "dark"

  return dark ? OPENBOTS_DARK_BACKGROUND : OPENBOTS_LIGHT_BACKGROUND
}

export function titlebarOverlay(mode: "light" | "dark" = tone(), zoom = 1) {
  return {
    color: "#00000000",
    symbolColor: mode === "dark" ? "white" : "black",
    height: Math.max(titlebarHeight, Math.round(titlebarHeight * zoom)),
  }
}
