import { describe, it, expect, beforeEach } from "bun:test"
import { readStoredColorScheme, writeStoredColorScheme, ensureMercuryThemeId, STORAGE_KEYS } from "./storage"
import { useTheme } from "./context"

describe("OpenBots Theme System", () => {
  beforeEach(() => {
    if (typeof localStorage === "object" && localStorage !== null) {
      localStorage.clear()
    }
  })

  it("defaults to system color scheme when unconfigured", () => {
    expect(readStoredColorScheme()).toBe("system")
  })

  it("persists light and dark color scheme preferences", () => {
    writeStoredColorScheme("dark")
    expect(readStoredColorScheme()).toBe("dark")
    writeStoredColorScheme("light")
    expect(readStoredColorScheme()).toBe("light")
  })

  it("migrates legacy stored theme ID to openbots", () => {
    if (typeof localStorage === "object" && localStorage !== null) {
      localStorage.setItem(STORAGE_KEYS.THEME_ID, "catppuccin")
    }
    ensureMercuryThemeId()
    if (typeof localStorage === "object" && localStorage !== null) {
      expect(localStorage.getItem(STORAGE_KEYS.THEME_ID)).toBe("openbots")
    }
  })

  it("useTheme exposes colorScheme, mode, and themeId", () => {
    const theme = useTheme()
    expect(theme.themeId()).toBe("openbots")
    expect(["light", "dark"]).toContain(theme.mode())
  })
})
