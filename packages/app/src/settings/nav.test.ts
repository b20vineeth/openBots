import { describe, expect, test } from "bun:test"
import { extensionNavSubtab, settingsNavigation } from "./nav"
import { parseSettingsView, settingsViewUrl } from "./route"

describe("settings navigation", () => {
  test("MCP Servers, Plugins, and Skills own the value that selects their panel", () => {
    for (const subtab of ["mcps", "plugins", "skills"] as const) {
      const view = parseSettingsView(`?tab=extensions&subtab=${subtab}`, false)

      expect(settingsNavigation(view)).toEqual({ value: `extensions:${subtab}`, selected: `extensions:${subtab}` })
    }
  })

  test("the value names a trigger and a panel, so the collection cannot reset", () => {
    // Regression: a value of `extensions` matched no trigger, so Tabs reset to its first item and jumped to
    // General. A value of `extensions:skills` with no panel mounted nothing. Both must now agree.
    expect(settingsNavigation({ type: "root", tab: "extensions", subtab: "skills" })).toEqual({
      value: "extensions:skills",
      selected: "extensions:skills",
    })
    expect(settingsNavigation({ type: "root", tab: "extensions" })).toEqual({
      value: "extensions:mcps",
      selected: "extensions:mcps",
    })
    expect(settingsNavigation({ type: "server", server: "local", tab: "extensions", subtab: "plugins" })).toEqual({
      value: "extensions:plugins",
      selected: "extensions:plugins",
    })
  })

  test("plain tabs render and highlight themselves", () => {
    expect(settingsNavigation({ type: "root", tab: "general" })).toEqual({ value: "general", selected: "general" })
    expect(settingsNavigation({ type: "root", tab: "providers" })).toEqual({
      value: "providers",
      selected: "providers",
    })
    expect(settingsNavigation({ type: "root", tab: "appearance" })).toEqual({
      value: "appearance",
      selected: "appearance",
    })
  })

  test("project settings keep their own extensions trigger", () => {
    // The project scope lists project tabs, not the extension items, so it keeps the plain page value.
    const view = parseSettingsView("?server=local&project=%2Frepo&tab=extensions", true)

    expect(view).toMatchObject({ type: "project", tab: "extensions" })
    expect(settingsNavigation(view)).toEqual({ value: "extensions", selected: "extensions" })
  })

  test("server settings keep their own tabs", () => {
    const view = parseSettingsView("?server=local&tab=providers", false)

    expect(view).toMatchObject({ type: "server", tab: "providers" })
    expect(settingsNavigation(view)).toEqual({ value: "providers", selected: "providers" })
  })

  test("extension navigation values map back to their subtab", () => {
    expect(extensionNavSubtab("extensions:mcps")).toBe("mcps")
    expect(extensionNavSubtab("extensions:plugins")).toBe("plugins")
    expect(extensionNavSubtab("extensions:skills")).toBe("skills")
    // Language servers belong to the project extensions page only, not to a sidebar item.
    expect(extensionNavSubtab("extensions:lsps")).toBeUndefined()
    expect(extensionNavSubtab("providers")).toBeUndefined()
  })

  test("extension subtabs survive the settings URL round trip", () => {
    for (const subtab of ["mcps", "plugins", "skills"] as const) {
      const url = settingsViewUrl({ type: "root", tab: "extensions", subtab })

      expect(url).toBe(`/settings?tab=extensions&subtab=${subtab}`)
      expect(parseSettingsView(url.replace("/settings", ""), false)).toMatchObject({
        type: "root",
        tab: "extensions",
        subtab,
      })
    }
  })

  test("project extension subtabs survive the settings URL round trip", () => {
    const url = settingsViewUrl({
      type: "project",
      server: "local",
      project: "/repo",
      parent: "root",
      tab: "extensions",
      subtab: "skills",
    })

    expect(parseSettingsView(url.replace("/settings", ""), true)).toMatchObject({
      type: "project",
      server: "local",
      project: "/repo",
      tab: "extensions",
      subtab: "skills",
    })
  })

  test("a composite navigation value is never stored as a tab", () => {
    // The settings surface stores `extensions` plus its own subtab; a composite tab falls back to general.
    expect(parseSettingsView("?tab=extensions:mcps", false)).toMatchObject({ type: "root", tab: "general" })
    expect(parseSettingsView("?tab=extensions:mcps&subtab=skills", false)).toMatchObject({
      type: "root",
      tab: "general",
    })
  })

  test("subtabs only apply to the extensions page", () => {
    expect(parseSettingsView("?tab=providers&subtab=skills", false)).toMatchObject({ type: "root", tab: "providers" })
    expect(settingsViewUrl({ type: "root", tab: "providers", subtab: "skills" })).toBe("/settings?tab=providers")
  })
})
