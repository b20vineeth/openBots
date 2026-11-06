import { describe, it, expect, beforeEach } from "bun:test"
import { readStoredColorScheme, writeStoredColorScheme, ensureMercuryThemeId, STORAGE_KEYS } from "./storage"
import { useTheme } from "./context"

// `useTheme` requires a provider by design; the delegation it performs is asserted in
// test-browser/theme-wrapper.test.ts, which stubs the UI context to inspect the mapping.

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


  it("refuses to read the theme outside a provider instead of inventing one", () => {
    expect(() => useTheme()).toThrow("Theme context must be used within a context provider")
  })
})
