import {
  createContext,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
  useContext,
  type ParentProps,
} from "solid-js"
import type { ColorScheme, MercuryThemeContextValue } from "./types"
import {
  ensureMercuryThemeId,
  readStoredColorScheme,
  writeStoredColorScheme,
} from "./storage"

function getSystemMode(): "light" | "dark" {
  if (typeof window !== "object" || typeof window.matchMedia !== "function") return "dark"
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

function applyThemeAttributes(mode: "light" | "dark") {
  if (typeof document === "undefined") return
  document.documentElement.dataset.theme = "mercury"
  document.documentElement.dataset.colorScheme = mode
  document.documentElement.style.backgroundColor = mode === "dark" ? "#10131c" : "#faf8ff"

  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) {
    meta.setAttribute("content", mode === "dark" ? "#10131c" : "#faf8ff")
  }
}

const MercuryThemeContext = createContext<MercuryThemeContextValue>()

export function MercuryThemeProvider(props: ParentProps<{ defaultScheme?: ColorScheme }>) {
  const [colorScheme, setScheme] = createSignal<ColorScheme>(
    props.defaultScheme ?? readStoredColorScheme(),
  )
  const [systemMode, setSystemMode] = createSignal<"light" | "dark">(getSystemMode())

  // Ensure stored theme ID is migrated to mercury
  onMount(() => {
    ensureMercuryThemeId()

    if (typeof window !== "object" || typeof window.matchMedia !== "function") return
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const listener = (e: MediaQueryListEvent) => {
      setSystemMode(e.matches ? "dark" : "light")
    }

    media.addEventListener("change", listener)
    onCleanup(() => media.removeEventListener("change", listener))
  })

  const mode = () => {
    const current = colorScheme()
    if (current === "system") return systemMode()
    return current
  }

  // Synchronize DOM attributes whenever mode changes
  createEffect(() => {
    const currentMode = mode()
    applyThemeAttributes(currentMode)
  })

  const setColorScheme = (scheme: ColorScheme) => {
    setScheme(scheme)
    writeStoredColorScheme(scheme)
    ensureMercuryThemeId()
  }

  const setTheme = (_id: string) => {
    // Mercury is the exclusive supported theme; enforce mercury
    ensureMercuryThemeId()
  }

  const value: MercuryThemeContextValue = {
    colorScheme,
    setColorScheme,
    mode,
    themeId: () => "mercury" as const,
    setTheme,
  }

  return (
    <MercuryThemeContext.Provider value={value}>
      {props.children}
    </MercuryThemeContext.Provider>
  )
}

export function useTheme(): MercuryThemeContextValue {
  const ctx = useContext(MercuryThemeContext)
  if (ctx) return ctx

  // Fallback if rendered outside of MercuryThemeProvider (e.g., isolated test or subcomponent)
  const fallbackScheme = readStoredColorScheme()
  const fallbackMode = fallbackScheme === "system" ? getSystemMode() : fallbackScheme

  return {
    colorScheme: () => fallbackScheme,
    setColorScheme: (scheme: ColorScheme) => {
      writeStoredColorScheme(scheme)
      applyThemeAttributes(scheme === "system" ? getSystemMode() : scheme)
    },
    mode: () => fallbackMode,
    themeId: () => "mercury" as const,
    setTheme: () => ensureMercuryThemeId(),
  }
}
