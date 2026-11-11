import { describe, expect, test } from "bun:test"
import { parseSettingsView, settingsViewRedirect, settingsViewUrl, type SettingsView } from "./route"

describe("settings route", () => {
  test("keeps root preferences at the canonical route", () => {
    expect(settingsViewUrl({ type: "root", tab: "general" })).toBe("/settings")
    expect(parseSettingsView("", false)).toEqual({ type: "root", tab: "general", subtab: undefined })
  })

  test("round trips one environment's details and drops the id on other pages", () => {
    const view: SettingsView = { type: "root", tab: "environments", variable: "envv_123" }

    expect(settingsViewUrl(view)).toBe("/settings?tab=environments&variable=envv_123")
    expect(parseSettingsView(new URL(settingsViewUrl(view), "http://localhost").search, false)).toEqual(view)
    // The parameter only addresses details on the Environments page.
    expect(parseSettingsView("?tab=general&variable=envv_123", false)).toEqual({ type: "root", tab: "general" })
    expect(parseSettingsView("?tab=environments", false)).toEqual({ type: "root", tab: "environments" })
  })

  test("round trips the Browser page", () => {
    expect(parseSettingsView("?tab=browser", false)).toEqual({ type: "root", tab: "browser", subtab: undefined })
    expect(settingsViewUrl({ type: "root", tab: "browser" })).toBe("/settings?tab=browser")
  })

  test("round trips root, server, and project pages", () => {
    const root: SettingsView = { type: "root", tab: "appearance" }
    const server: SettingsView = { type: "server", server: "wsl:Debian", tab: "providers" }

    const project: SettingsView = {
      type: "project",
      server: "local",
      project: "C:\\work folder",
      parent: "server",
      tab: "skills",
      subtab: undefined,
    }

    expect(parseSettingsView(new URL(settingsViewUrl(root), "http://localhost").search, false)).toEqual({
      ...root,
      subtab: undefined,
    })
    expect(parseSettingsView(new URL(settingsViewUrl(server), "http://localhost").search, true)).toEqual({
      ...server,
      subtab: undefined,
    })
    expect(parseSettingsView(new URL(settingsViewUrl(project), "http://localhost").search, true)).toEqual(project)
  })

  test("round trips every project page, including permission activity", () => {
    // A page the nav offers but the route rejects falls back to General, so the tab is unreachable.
    for (const tab of ["permissions", "activity", "skills"] as const) {
      const view: SettingsView = { type: "project", server: "local", project: "/work", parent: "root", tab }
      expect(settingsViewUrl(view)).toBe(`/settings?server=local&project=%2Fwork&tab=${tab}`)
      expect(parseSettingsView(new URL(settingsViewUrl(view), "http://localhost").search, false)).toEqual({
        ...view,
        subtab: undefined,
      })
    }
  })

  test("opens General for the removed Worktrees pages at every scope", () => {
    expect(parseSettingsView("?tab=workspaces", false)).toEqual({ type: "root", tab: "general" })
    // A saved server route keeps its server instead of falling back to root General.
    expect(parseSettingsView("?server=local&tab=workspaces", true)).toEqual({
      type: "server",
      server: "local",
      tab: "general",
      subtab: undefined,
    })
  })

  test("opens a project's General for its removed Worktrees and Extensions pages", () => {
    // A saved project route must keep its project; falling back to root General would lose the screen.
    const general: SettingsView = {
      type: "project",
      server: "local",
      project: "/work",
      parent: "root",
      tab: "general",
      subtab: undefined,
    }

    expect(parseSettingsView("?server=local&project=%2Fwork&tab=extensions", false)).toEqual(general)
    expect(parseSettingsView("?server=local&project=%2Fwork&tab=workspaces", false)).toEqual(general)
    expect(parseSettingsView("?server=local&projectID=proj_1&tab=workspaces", false)).toEqual({
      ...general,
      project: "",
      projectID: "proj_1",
    })
  })

  test("derives project ancestry and keeps search reveal state transient", () => {
    expect(
      parseSettingsView("?server=local&project=%2Fwork&tab=skills", false, {
        target: "settings-project-skills",
        searchActivation: 2,
      }),
    ).toEqual({
      type: "project",
      server: "local",
      project: "/work",
      parent: "root",
      tab: "skills",
      subtab: undefined,
      target: "settings-project-skills",
      searchActivation: 2,
    })
  })

  test("keeps a restored server page until the server lists load", () => {
    const view: SettingsView = { type: "server", server: "wsl:Debian", tab: "providers" }
    const local = { key: "local", connected: true, starting: false }
    const wsl = { key: "wsl:Debian", connected: false, starting: true }

    expect(settingsViewRedirect({ view, loaded: false, servers: [local] })).toBeUndefined()
    expect(settingsViewRedirect({ view, loaded: true, servers: [local, wsl] })).toBeUndefined()
    expect(settingsViewRedirect({ view, loaded: true, servers: [local] })).toEqual({ type: "back" })
  })

  test("keeps a project page while its server starts", () => {
    const view: SettingsView = {
      type: "project",
      server: "wsl:Debian",
      project: "/work",
      parent: "server",
      tab: "general",
    }

    const local = { key: "local", connected: true, starting: false }

    expect(
      settingsViewRedirect({
        view,
        loaded: true,
        servers: [local, { key: "wsl:Debian", connected: false, starting: true }],
      }),
    ).toBeUndefined()
    expect(
      settingsViewRedirect({
        view,
        loaded: true,
        servers: [local, { key: "wsl:Debian", connected: false, starting: false }],
      }),
    ).toEqual({ type: "server", server: "wsl:Debian" })
  })

  test("moves a single server's page to the root settings", () => {
    const local = { key: "local", connected: true, starting: false }
    expect(
      settingsViewRedirect({
        view: { type: "server", server: "local", tab: "general" },
        loaded: true,
        servers: [local],
      }),
    ).toEqual({ type: "root", tab: "servers" })
    expect(
      settingsViewRedirect({
        view: { type: "server", server: "local", tab: "providers" },
        loaded: true,
        servers: [local],
      }),
    ).toEqual({ type: "root", tab: "providers" })
  })

  test("round trips root extensions subtabs for mcps, plugins, and skills", () => {
    const mcps: SettingsView = { type: "root", tab: "extensions", subtab: "mcps" }
    const plugins: SettingsView = { type: "root", tab: "extensions", subtab: "plugins" }
    const skills: SettingsView = { type: "root", tab: "extensions", subtab: "skills" }

    expect(settingsViewUrl(mcps)).toBe("/settings?tab=extensions&subtab=mcps")
    expect(settingsViewUrl(plugins)).toBe("/settings?tab=extensions&subtab=plugins")
    expect(settingsViewUrl(skills)).toBe("/settings?tab=extensions&subtab=skills")

    expect(parseSettingsView(new URL(settingsViewUrl(mcps), "http://localhost").search, false)).toEqual(mcps)
    expect(parseSettingsView(new URL(settingsViewUrl(plugins), "http://localhost").search, false)).toEqual(plugins)
    expect(parseSettingsView(new URL(settingsViewUrl(skills), "http://localhost").search, false)).toEqual(skills)
  })

  test("opens General for the removed Models tab", () => {
    // Bookmarks and restored routes from before the page existed must still land somewhere real.
    expect(parseSettingsView("?tab=models", false)).toEqual({ type: "root", tab: "general" })
    expect(parseSettingsView("?server=local&tab=models", true)).toEqual({ type: "root", tab: "general" })
    expect(parseSettingsView("?project=%2Fwork&server=local&tab=models", true)).toEqual({ type: "root", tab: "general" })
  })

  test("accepts a sidebar item's own value as a deep link", () => {
    // Every sidebar trigger carries `extensions:<subtab>`, so that exact value must restore the same page.
    expect(parseSettingsView("?tab=extensions:skills", false)).toMatchObject({
      type: "root",
      tab: "extensions",
      subtab: "skills",
    })
    expect(parseSettingsView("?server=local&tab=extensions:plugins", true)).toMatchObject({
      type: "server",
      server: "local",
      tab: "extensions",
      subtab: "plugins",
    })
    // The project Extensions page is gone, so its own deep link opens General and keeps the project.
    expect(parseSettingsView("?server=local&project=%2Fwork&tab=extensions:plugins", false)).toMatchObject({
      type: "project",
      project: "/work",
      tab: "general",
      subtab: "plugins",
    })
    // The canonical subtab wins when both forms are present.
    expect(parseSettingsView("?tab=extensions:skills&subtab=plugins", false)).toMatchObject({ subtab: "plugins" })
    // Language servers remain project-only, and an unknown composite value still falls back to General.
    expect(parseSettingsView("?tab=extensions:lsps", false)).toMatchObject({ tab: "extensions", subtab: undefined })
    expect(parseSettingsView("?tab=extensions:nope", false)).toMatchObject({ tab: "general" })
  })

  test("falls back for invalid scope and tab combinations", () => {
    expect(parseSettingsView("?tab=unknown", false)).toEqual({ type: "root", tab: "general" })
    expect(parseSettingsView("?project=%2Fwork&tab=extensions", false)).toEqual({ type: "root", tab: "general" })
    expect(parseSettingsView("?server=local&tab=about", true)).toEqual({ type: "root", tab: "general" })
    expect(parseSettingsView("?tab=toString", false)).toEqual({ type: "root", tab: "general" })
    expect(parseSettingsView("?tab=extensions&subtab=toString", false)).toEqual({
      type: "root",
      tab: "extensions",
      subtab: undefined,
    })
    expect(parseSettingsView("?tab=extensions&subtab=lsps", false)).toEqual({
      type: "root",
      tab: "extensions",
      subtab: undefined,
    })
  })
})
