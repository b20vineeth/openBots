import { useTheme as useUiTheme, type ColorScheme } from "@openbots/ui/theme"
import type { ParentProps } from "solid-js"
import type { MercuryThemeContextValue } from "./types"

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

export function ensureOpenBotsThemeId(): void {
  // Provided for backward compatibility during migration
  if (typeof localStorage !== "object" || localStorage === null) return
  try {
    localStorage.setItem("openbots-theme-id", "openbots")
  } catch {}
}

export const ensureMercuryThemeId = ensureOpenBotsThemeId

export function OpenBotsThemeProvider(props: ParentProps<{ defaultScheme?: ColorScheme }>) {
  return <>{props.children}</>
}

export const MercuryThemeProvider = OpenBotsThemeProvider

export function useTheme(): MercuryThemeContextValue {
  const uiTheme = useUiTheme()

  return {
    colorScheme: uiTheme.colorScheme,
    setColorScheme: uiTheme.setColorScheme,
    mode: uiTheme.mode,
    themeId: () => "openbots" as any,
    setTheme: uiTheme.setTheme,
  }
}
