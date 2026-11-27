import { describe, expect, mock, test } from "bun:test"

// Modules loaded later in this process import Electron's default export, so the mock has to expose it.
mock.module("electron", () => {
  const api = {
    BrowserWindow: class MockBrowserWindow {
      static getFocusedWindow() {
        return null
      }
      static fromWebContents() {
        return null
      }
    },
    protocol: {
      registerSchemesAsPrivileged: () => {},
    },
    ipcMain: {
      on: () => {},
    },
    app: {
      getPath: () => "mock/path",
      isPackaged: false,
      quit: () => {},
    },
    nativeTheme: {
      shouldUseDarkColors: false,
    },
    screen: {
      getAllDisplays: () => [],
      getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }),
      getDisplayMatching: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }),
    },
  }

  return { ...api, default: api }
})

describe("Frontend Source Inspection Restrictions", async () => {
  const { isInspectionInput } = await import("../src/main/windows/security")
  const { DESKTOP_MENU } = await import("@openbots/app/desktop-menu")

  describe("Keyboard Shortcut Blocking (Windows, Linux, macOS)", () => {
    test("blocks F12 shortcut on all platforms", () => {
      expect(isInspectionInput({ type: "keyDown", key: "F12" })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "f12" })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "", code: "F12" })).toBe(true)
      // KeyUp is ignored
      expect(isInspectionInput({ type: "keyUp", key: "F12" })).toBe(false)
    })

    test("blocks Windows/Linux inspection shortcuts: Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C", () => {
      expect(isInspectionInput({ type: "keyDown", key: "I", control: true, shift: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "i", control: true, shift: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "J", control: true, shift: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "j", control: true, shift: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "C", control: true, shift: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "c", control: true, shift: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "", code: "KeyI", control: true, shift: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "", code: "KeyJ", control: true, shift: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "", code: "KeyC", control: true, shift: true })).toBe(true)
    })

    test("blocks Windows/Linux View Source: Ctrl+U", () => {
      expect(isInspectionInput({ type: "keyDown", key: "u", control: true, alt: false })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "U", control: true, alt: false })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "", code: "KeyU", control: true, alt: false })).toBe(true)
    })

    test("blocks macOS inspection shortcuts: Cmd+Alt+I, Cmd+Alt+J, Cmd+Alt+C, Cmd+Alt+U", () => {
      expect(isInspectionInput({ type: "keyDown", key: "i", meta: true, alt: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "j", meta: true, alt: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "c", meta: true, alt: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "u", meta: true, alt: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "", code: "KeyI", meta: true, alt: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "", code: "KeyJ", meta: true, alt: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "", code: "KeyC", meta: true, alt: true })).toBe(true)
      expect(isInspectionInput({ type: "keyDown", key: "", code: "KeyU", meta: true, alt: true })).toBe(true)
    })

    test("preserves normal editor typing and editing shortcuts", () => {
      // Normal keys
      expect(isInspectionInput({ type: "keyDown", key: "a" })).toBe(false)
      expect(isInspectionInput({ type: "keyDown", key: "Escape" })).toBe(false)
      // Normal editor shortcuts: Ctrl+C (copy), Ctrl+V (paste), Ctrl+X (cut), Ctrl+Z (undo), Ctrl+A (select all), Ctrl+F (find)
      expect(isInspectionInput({ type: "keyDown", key: "c", control: true, shift: false, alt: false })).toBe(false)
      expect(isInspectionInput({ type: "keyDown", key: "v", control: true, shift: false, alt: false })).toBe(false)
      expect(isInspectionInput({ type: "keyDown", key: "x", control: true, shift: false, alt: false })).toBe(false)
      expect(isInspectionInput({ type: "keyDown", key: "z", control: true, shift: false, alt: false })).toBe(false)
      expect(isInspectionInput({ type: "keyDown", key: "a", control: true, shift: false, alt: false })).toBe(false)
      expect(isInspectionInput({ type: "keyDown", key: "f", control: true, shift: false, alt: false })).toBe(false)
      // macOS normal shortcuts: Cmd+C, Cmd+V, Cmd+Z
      expect(isInspectionInput({ type: "keyDown", key: "c", meta: true, alt: false, shift: false })).toBe(false)
      expect(isInspectionInput({ type: "keyDown", key: "v", meta: true, alt: false, shift: false })).toBe(false)
      expect(isInspectionInput({ type: "keyDown", key: "z", meta: true, alt: false, shift: false })).toBe(false)
    })
  })

  describe("Application Menu Restrictions", () => {
    test("DESKTOP_MENU does not include toggleDeveloperTools or view.toggleDevTools", () => {
      const allItems = DESKTOP_MENU.flatMap((m) => m.items ?? [])

      const hasDevTools = allItems.some(
        (item) =>
          ("action" in item && item.action === "view.toggleDevTools") ||
          ("role" in item && item.role === "toggleDevTools") ||
          ("labelKey" in item && item.labelKey === "desktop.menu.toggleDeveloperTools"),
      )

      expect(hasDevTools).toBe(false)
    })
  })
})
