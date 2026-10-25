import { describe, it, expect, beforeEach } from "bun:test"
import { readStoredColorScheme, writeStoredColorScheme, ensureMercuryThemeId, STORAGE_KEYS } from "./storage"
import { useTheme } from "./context"

describe("Mercury Theme System", () => {
  beforeEach(() => {
    if (typeof localStorage === "object") {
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

  it("migrates non-mercury stored theme ID to mercury", () => {
    if (typeof localStorage === "object") {
      localStorage.setItem(STORAGE_KEYS.THEME_ID, "catppuccin")
    }
    ensureMercuryThemeId()
    if (typeof localStorage === "object") {
      expect(localStorage.getItem(STORAGE_KEYS.THEME_ID)).toBe("mercury")
    }
  })

  it("useTheme exposes colorScheme, mode, and themeId", () => {
    const theme = useTheme()
    expect(theme.themeId()).toBe("mercury")
    expect(["light", "dark"]).toContain(theme.mode())
  })
})
