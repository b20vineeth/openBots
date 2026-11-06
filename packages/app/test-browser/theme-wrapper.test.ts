import { expect, mock, test } from "bun:test"
import { createSignal } from "solid-js"

// The app's theme context is a thin adapter over the UI theme context. This harness cannot mount providers
// (its JSX runtime evaluates children eagerly), so the adapter is exercised against a stubbed UI context that
// reports known values, which is what makes the mapping assertable rather than guessed.
const scheme = createSignal<"light" | "dark" | "system">("system")
const resolved = createSignal<"light" | "dark">("light")
const calls: string[] = []

mock.module("@openbots/ui/theme", () => ({
  ThemeProvider: (props: { children?: unknown }) => props.children,
  STORAGE_KEYS: { COLOR_SCHEME: "openbots-color-scheme", THEME_ID: "openbots-theme-id" },
  OPENBOTS_THEME_ID: "openbots",
  readStorage: () => undefined,
  writeStorage: () => undefined,
  removeStorage: () => undefined,
  readStoredColorScheme: () => "system",
  writeStoredColorScheme: () => undefined,
  migrateStoredPreferences: () => ({ scheme: "system" }),
  useTheme: () => ({
    colorScheme: scheme[0],
    mode: resolved[0],
    setColorScheme: (value: "light" | "dark" | "system") => {
      calls.push(`scheme:${value}`)
      scheme[1](value)
      resolved[1](value === "dark" ? "dark" : "light")
    },
    setTheme: (id: string) => calls.push(`theme:${id}`),
  }),
}))

const { useTheme } = await import("@/settings/theme/context")

test("delegates colorScheme, mode and setColorScheme, and reports the openbots theme id", () => {
  const theme = useTheme()

  expect(theme.themeId()).toBe("openbots")
  expect(theme.colorScheme()).toBe("system")
  expect(theme.mode()).toBe("light")

  theme.setColorScheme("dark")
  expect(calls).toContain("scheme:dark")
  expect(theme.colorScheme()).toBe("dark")
  expect(theme.mode()).toBe("dark")

  theme.setColorScheme("light")
  expect(theme.mode()).toBe("light")
})