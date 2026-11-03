// @refresh reload

import { createEffect, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createSimpleContext } from "../context/helper"
import oc2ThemeJson from "./themes/oc-2.json"
import type { DesktopTheme } from "./types"
import {
  OPENBOTS_THEME_ID,
  STORAGE_KEYS,
  migrateStoredPreferences,
  writeStorage,
  type ColorScheme,
} from "./storage"

export type { ColorScheme } from "./storage"

const THEME_STYLE_ID = "oc-theme"

const names: Record<string, string> = {
  openbots: "OpenBots",
  "openbots-light": "OpenBots Light",
  "openbots-dark": "OpenBots Dark",
  "oc-2": "openbots",
  mercury: "Mercury",
}

const oc2Theme = oc2ThemeJson as DesktopTheme

export function getSystemMode(): "light" | "dark" {
  if (typeof window !== "object" || typeof window.matchMedia !== "function") return "light"
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

export function applyThemeDom(mode: "light" | "dark", themeId: string = OPENBOTS_THEME_ID) {
  if (typeof document === "undefined") return
  const isDark = mode === "dark"

  // Ensure preload artifacts are cleaned
  document.getElementById("oc-theme-preload")?.remove()

  // Clean obsolete dynamic theme stylesheet if present
  document.getElementById(THEME_STYLE_ID)?.remove()

  document.documentElement.dataset.theme = themeId
  document.documentElement.dataset.colorScheme = mode
  document.documentElement.style.colorScheme = mode
  document.documentElement.style.backgroundColor = isDark ? "#101118" : "#f7f8fc"

  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) {
    meta.setAttribute("content", isDark ? "#101118" : "#f7f8fc")
  }
}

export const { use: useTheme, provider: ThemeProvider } = createSimpleContext({
  name: "Theme",
  init: (props: {
    defaultTheme?: string
    onThemeApplied?: (theme: DesktopTheme, mode: "light" | "dark", scheme: ColorScheme) => void
  }) => {
    const initial = migrateStoredPreferences()
    const colorScheme = initial.scheme
    const mode = colorScheme === "system" ? getSystemMode() : colorScheme
    const themeId = OPENBOTS_THEME_ID

    const [store, setStore] = createStore({
      themes: {
        "oc-2": oc2Theme,
      } as Record<string, DesktopTheme>,
      themeId,
      colorScheme,
      mode,
      previewThemeId: null as string | null,
      previewScheme: null as ColorScheme | null,
    })

    const applyTheme = (_theme: DesktopTheme | undefined, tid: string, m: "light" | "dark", scheme: ColorScheme) => {
      applyThemeDom(m, tid)
      props.onThemeApplied?.(store.themes[tid] ?? oc2Theme, m, scheme)
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEYS.COLOR_SCHEME && e.newValue) {
        const nextScheme = (e.newValue === "light" || e.newValue === "dark" || e.newValue === "system")
          ? (e.newValue as ColorScheme)
          : "system"
        setStore("colorScheme", nextScheme)
        setStore("mode", nextScheme === "system" ? getSystemMode() : nextScheme)
      }
    }

    onMount(() => {
      makeEventListener(window, "storage", onStorage)

      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)")
      const onMedia = () => {
        if (store.colorScheme !== "system") return
        setStore("mode", getSystemMode())
      }
      makeEventListener(mediaQuery, "change", onMedia)

      // Ensure storage preference migration ran
      migrateStoredPreferences()
    })

    createEffect(() => {
      applyTheme(store.themes[store.themeId], store.themeId, store.mode, store.colorScheme)
    })

    const setColorScheme = (scheme: ColorScheme) => {
      const validScheme = scheme === "light" || scheme === "dark" || scheme === "system" ? scheme : "system"
      setStore("colorScheme", validScheme)
      writeStorage(STORAGE_KEYS.COLOR_SCHEME, validScheme)
      setStore("mode", validScheme === "system" ? getSystemMode() : validScheme)
    }

    const setTheme = (id: string) => {
      if (id === "openbots-light" || id === "light") {
        setColorScheme("light")
      } else if (id === "openbots-dark" || id === "dark") {
        setColorScheme("dark")
      } else if (id === "system") {
        setColorScheme("system")
      }
      setStore("themeId", OPENBOTS_THEME_ID)
      writeStorage(STORAGE_KEYS.THEME_ID, OPENBOTS_THEME_ID)
    }

    return {
      themeId: () => store.themeId,
      colorScheme: () => store.colorScheme,
      mode: () => store.mode,
      ids: () => ["openbots-light", "openbots-dark"],
      name: (id: string) => names[id] ?? id,
      loadThemes: () => Promise.resolve(store.themes),
      themes: () => store.themes,
      setTheme,
      setColorScheme,
      registerTheme: (theme: DesktopTheme) => setStore("themes", theme.id, theme),
      previewTheme: (id: string) => {
        if (id === "openbots-light" || id === "light") {
          setStore("previewScheme", "light")
        } else if (id === "openbots-dark" || id === "dark") {
          setStore("previewScheme", "dark")
        }
      },
      previewColorScheme: (scheme: ColorScheme) => {
        setStore("previewScheme", scheme)
        const mode = scheme === "system" ? getSystemMode() : scheme
        applyThemeDom(mode, OPENBOTS_THEME_ID)
      },
      commitPreview: () => {
        if (store.previewScheme) {
          setColorScheme(store.previewScheme)
        }
        setStore("previewScheme", null)
      },
      cancelPreview: () => {
        setStore("previewScheme", null)
        applyThemeDom(store.mode, OPENBOTS_THEME_ID)
      },
    }
  },
})
