import { describe, it, expect, beforeEach } from "bun:test"
import { readFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"

// In non-DOM test environments, supply a minimal mock for localStorage
if (typeof globalThis.localStorage === "undefined") {
  const store = new Map<string, string>()
  const mockStorage: Storage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value))
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => {
      store.clear()
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    length: 0,
  }
  Object.defineProperty(globalThis, "localStorage", {
    value: mockStorage,
    writable: true,
  })
}

import {
  readStorage,
  writeStorage,
  readStoredColorScheme,
  writeStoredColorScheme,
  migrateStoredPreferences,
  STORAGE_KEYS,
  OPENBOTS_THEME_ID,
} from "../src/theme/storage"

describe("@openbots/ui OpenBots Theme Architecture & Runtime", () => {
  const root = resolve(import.meta.dir, "..")

  beforeEach(() => {
    localStorage.clear()
  })

  it("exports openbots-light.css and openbots-dark.css", () => {
    expect(existsSync(resolve(root, "src/themes/openbots-light.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/themes/openbots-dark.css"))).toBe(true)
  })

  it("verifies openbots-light.css contains approved Midnight Studio Light palette", () => {
    const css = readFileSync(resolve(root, "src/themes/openbots-light.css"), "utf8")
    expect(css).toMatch(/--ob-canvas:\s*#f7f8fc;/)
    expect(css).toMatch(/--ob-sidebar:\s*#ffffff;/)
    expect(css).toMatch(/--ob-surface-card:\s*#ffffff;/)
    expect(css).toMatch(/--ob-surface-elevated:\s*#f0f2f8;/)
    expect(css).toMatch(/--ob-surface-hover:\s*#f2f1fd;/)
    expect(css).toMatch(/--ob-surface-selected:\s*#efedff;/)
    expect(css).toMatch(/--ob-border:\s*#e2e5ee;/)
    expect(css).toMatch(/--ob-text-primary:\s*#1c2030;/)
    expect(css).toMatch(/--ob-text-secondary:\s*#667085;/)
    expect(css).toMatch(/--ob-text-muted:\s*#8991a3;/)
    expect(css).toMatch(/--ob-primary:\s*#6558dc;/)
    expect(css).toMatch(/--ob-primary-hover:\s*#5346d1;/)
    expect(css).toMatch(/--ob-success:\s*#168b63;/)
    expect(css).toMatch(/--ob-warning:\s*#b7791f;/)
    expect(css).toMatch(/--ob-danger:\s*#d74757;/)
    // Must NOT have implicit dark-mode fallback on light selectors
    expect(css).not.toContain(":root:not([data-color-scheme=\"light\"])")
  })

  it("verifies openbots-dark.css contains approved OpenBots Dark palette", () => {
    const css = readFileSync(resolve(root, "src/themes/openbots-dark.css"), "utf8")
    expect(css).toMatch(/--ob-canvas:\s*#101118;/)
    expect(css).toMatch(/--ob-sidebar:\s*#161821;/)
    expect(css).toMatch(/--ob-surface-card:\s*#1b1e29;/)
    expect(css).toMatch(/--ob-surface-elevated:\s*#242735;/)
    expect(css).toMatch(/--ob-surface-hover:\s*#292d3b;/)
    expect(css).toMatch(/--ob-surface-selected:\s*#302b50;/)
    expect(css).toMatch(/--ob-border:\s*#323646;/)
    expect(css).toMatch(/--ob-text-primary:\s*#f4f5fa;/)
    expect(css).toMatch(/--ob-text-secondary:\s*#a2a7ba;/)
    expect(css).toMatch(/--ob-text-muted:\s*#858ba0;/)
    expect(css).toMatch(/--ob-primary:\s*#8b82f6;/)
    expect(css).toMatch(/--ob-primary-hover:\s*#a198ff;/)
    expect(css).toMatch(/--ob-success:\s*#40b58b;/)
    expect(css).toMatch(/--ob-warning:\s*#d6a65b;/)
    expect(css).toMatch(/--ob-danger:\s*#ef7887;/)
    // Must NOT have implicit dark-mode fallback without explicit selector
    expect(css).not.toContain(":root:not([data-color-scheme=\"light\"])")
  })

  it("preserves valid saved colorScheme preference and defaults safely to system", () => {
    expect(readStoredColorScheme()).toBe("system")
    writeStoredColorScheme("dark")
    expect(readStoredColorScheme()).toBe("dark")
    writeStoredColorScheme("light")
    expect(readStoredColorScheme()).toBe("light")
    // Unknown value defaults safely to system, never assumed dark
    writeStorage(STORAGE_KEYS.COLOR_SCHEME, "unknown-custom-theme")
    expect(readStoredColorScheme()).toBe("system")
  })

  it("migrates legacy theme IDs deterministically to openbots", () => {
    writeStorage(STORAGE_KEYS.THEME_ID, "mercury")
    writeStorage(STORAGE_KEYS.THEME_CSS_LIGHT, "legacy-css")
    writeStorage(STORAGE_KEYS.THEME_CSS_DARK, "legacy-css")
    const migrated = migrateStoredPreferences()
    expect(migrated.themeId).toBe(OPENBOTS_THEME_ID)
    expect(readStorage(STORAGE_KEYS.THEME_ID)).toBe(OPENBOTS_THEME_ID)
    expect(readStorage(STORAGE_KEYS.THEME_CSS_LIGHT)).toBe(null)
    expect(readStorage(STORAGE_KEYS.THEME_CSS_DARK)).toBe(null)
  })
})
