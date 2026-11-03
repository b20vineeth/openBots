import { beforeEach, describe, expect, test } from "bun:test"

const src = await Bun.file(new URL("../public/oc-theme-preload.js", import.meta.url)).text()

const run = () => Function(src)()

const setSystemDark = (matches: boolean) =>
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches }) as MediaQueryList,
    configurable: true,
  })

beforeEach(() => {
  document.head.innerHTML = ""
  document.documentElement.removeAttribute("data-theme")
  document.documentElement.removeAttribute("data-color-scheme")
  document.documentElement.style.removeProperty("background-color")
  document.documentElement.style.removeProperty("color-scheme")
  localStorage.clear()
  setSystemDark(false)
})

describe("theme preload", () => {
  test.each([
    { stored: undefined, systemDark: false, scheme: "light", background: "#f7f8fc" },
    { stored: "dark", systemDark: false, scheme: "dark", background: "#101118" },
    { stored: "light", systemDark: true, scheme: "light", background: "#f7f8fc" },
    { stored: "system", systemDark: true, scheme: "dark", background: "#101118" },
  ])(
    "paints OpenBots theme in $scheme for stored scheme $stored (system dark: $systemDark)",
    ({ stored, systemDark, scheme, background }) => {
      setSystemDark(systemDark)

      if (stored) localStorage.setItem("openbots-color-scheme", stored)
      run()

      expect(document.documentElement.dataset.theme).toBe("openbots")
      expect(document.documentElement.dataset.colorScheme).toBe(scheme)
      expect(document.documentElement.style.backgroundColor).toBe(background)
      expect(document.documentElement.style.colorScheme).toBe(scheme)
    },
  )
})
