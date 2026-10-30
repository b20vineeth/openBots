import { describe, expect, test } from "bun:test"
import { acceptsTarget, fileManagerApp, openAppsForOS } from "./open-in-spec"

const WINDOWS_ONLY = ["notepad", "notepad-plus-plus", "windows-terminal", "git-bash"]

const MACOS_ONLY = ["textedit", "terminal", "iterm2", "ghostty", "warp", "xcode", "textmate"]

describe("Open in catalog", () => {
  test("keeps the Windows priority order", () => {
    const ids = openAppsForOS("windows").map((app) => app.id)

    expect(ids.slice(0, 7)).toEqual([
      "vscode",
      "intellij-idea",
      "notepad",
      "notepad-plus-plus",
      "windows-terminal",
      "powershell",
      "git-bash",
    ])
  })

  test("keeps the macOS priority order", () => {
    const ids = openAppsForOS("macos").map((app) => app.id)

    expect(ids.slice(0, 5)).toEqual(["vscode", "intellij-idea", "textedit", "terminal", "powershell"])
  })

  test("never offers another platform's apps", () => {
    const macos = openAppsForOS("macos").map((app) => app.id)
    const windows = openAppsForOS("windows").map((app) => app.id)
    const linux = openAppsForOS("linux").map((app) => app.id)

    for (const id of WINDOWS_ONLY) {
      expect(macos).not.toContain(id)
      expect(linux).not.toContain(id)
    }

    for (const id of MACOS_ONLY) {
      expect(windows).not.toContain(id)
      expect(linux).not.toContain(id)
    }
  })

  test("names the file manager per platform", () => {
    expect(fileManagerApp("windows")).toEqual({ label: "open.fileExplorer", icon: "file-explorer" })
    expect(fileManagerApp("macos")).toEqual({ label: "open.finder", icon: "finder" })
    expect(fileManagerApp("linux")).toEqual({ label: "open.fileManager", icon: "finder" })
  })

  test("drops file-only editors from a folder menu", () => {
    expect(acceptsTarget(["file"], "directory")).toBe(false)
    expect(acceptsTarget(["directory"], "file")).toBe(true)
    expect(acceptsTarget(["directory", "file"], "directory")).toBe(true)
    expect(acceptsTarget(undefined, "directory")).toBe(true)
  })
})
