export type ColorScheme = "light" | "dark" | "system"

export type ThemePreference = {
  themeId: "openbots"
  colorScheme: ColorScheme
}

export type ThemeName = "OpenBots" | "OpenBots Light" | "OpenBots Dark"

export interface MercuryThemeContextValue {
  colorScheme: () => ColorScheme
  setColorScheme: (scheme: ColorScheme) => void
  mode: () => "light" | "dark"
  themeId: () => "openbots"
  setTheme: (id: string) => void
}
