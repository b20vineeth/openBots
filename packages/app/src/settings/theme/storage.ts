export {
  STORAGE_KEYS,
  OPENBOTS_THEME_ID,
  readStorage,
  writeStorage,
  removeStorage,
  readStoredColorScheme,
  writeStoredColorScheme,
  migrateStoredPreferences,
} from "@openbots/ui/theme"

export function ensureMercuryThemeId(): void {
  if (typeof localStorage !== "object" || localStorage === null) return
  try {
    localStorage.setItem("openbots-theme-id", "openbots")
  } catch {}
}
