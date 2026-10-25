import type { ColorScheme } from "./types"

export const STORAGE_KEYS = {
  THEME_ID: "opencode-theme-id",
  COLOR_SCHEME: "opencode-color-scheme",
} as const

export function readStorage(key: string): string | null {
  if (typeof localStorage !== "object") return null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStorage(key: string, value: string): void {
  if (typeof localStorage !== "object") return
  try {
    localStorage.setItem(key, value)
  } catch {}
}

export function readStoredColorScheme(): ColorScheme {
  const stored = readStorage(STORAGE_KEYS.COLOR_SCHEME)
  if (stored === "light" || stored === "dark" || stored === "system") {
    return stored
  }
  return "system"
}

export function writeStoredColorScheme(scheme: ColorScheme): void {
  writeStorage(STORAGE_KEYS.COLOR_SCHEME, scheme)
}

export function ensureMercuryThemeId(): void {
  const current = readStorage(STORAGE_KEYS.THEME_ID)
  if (current !== "mercury") {
    writeStorage(STORAGE_KEYS.THEME_ID, "mercury")
  }
}
