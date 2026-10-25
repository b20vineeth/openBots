export type ColorScheme = "light" | "dark" | "system"

export type ThemePreference = {
  themeId: "mercury"
  colorScheme: ColorScheme
}

export type ThemeName = "Mercury" | "Mercury Light" | "Mercury Dark"

export interface MercuryThemeContextValue {
  colorScheme: () => ColorScheme
  setColorScheme: (scheme: ColorScheme) => void
  mode: () => "light" | "dark"
  themeId: () => "mercury"
  setTheme: (id: string) => void
}
