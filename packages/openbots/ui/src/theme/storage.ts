export type ColorScheme = "light" | "dark" | "system"

export const STORAGE_KEYS = {
  THEME_ID: "openbots-theme-id",
  COLOR_SCHEME: "openbots-color-scheme",
  THEME_CSS_LIGHT: "openbots-theme-css-light",
  THEME_CSS_DARK: "openbots-theme-css-dark",
} as const

export const OPENBOTS_THEME_ID = "openbots"

export function readStorage(key: string): string | null {
  if (typeof localStorage !== "object" || localStorage === null) return null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStorage(key: string, value: string): void {
  if (typeof localStorage !== "object" || localStorage === null) return
  try {
    localStorage.setItem(key, value)
  } catch {}
}

export function removeStorage(key: string): void {
  if (typeof localStorage !== "object" || localStorage === null) return
  try {
    localStorage.removeItem(key)
  } catch {}
}

/**
 * Validates and preserves the user's stored appearance preference.
 * Defaults strictly to "system" when no valid preference is found.
 * Never defaults an unknown value to dark or light.
 */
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

/**
 * Migrates any stored theme identifier to the single OpenBots theme authority.
 * Cleans up legacy cached CSS strings.
 */
export function migrateStoredPreferences(): { themeId: string; scheme: ColorScheme } {
  const currentTheme = readStorage(STORAGE_KEYS.THEME_ID)
  const scheme = readStoredColorScheme()

  if (currentTheme !== OPENBOTS_THEME_ID) {
    writeStorage(STORAGE_KEYS.THEME_ID, OPENBOTS_THEME_ID)
  }

  // Remove stale cached CSS payloads from old theme engine
  removeStorage(STORAGE_KEYS.THEME_CSS_LIGHT)
  removeStorage(STORAGE_KEYS.THEME_CSS_DARK)

  return { themeId: OPENBOTS_THEME_ID, scheme }
}
