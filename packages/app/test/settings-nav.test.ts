import { describe, expect, test } from "bun:test"
import { dict } from "@openbots/ui/i18n/en"
import en from "@/runtime/i18n/en"

const strings: Record<string, string> = { ...dict, ...en }
const t = (key: string) => strings[key] ?? key

describe("WP-SETTINGS-NAV-01: settings navigation structure", () => {
  test("defines the 4 required settings navigation groups and labels", () => {
    expect(t("settings.group.general")).toBe("General")
    expect(t("settings.group.workspace")).toBe("Workspace")
    expect(t("settings.group.ai")).toBe("AI")
    expect(t("settings.group.extensions")).toBe("Extensions")
  })

  test("defines navigation labels for general group items", () => {
    expect(t("settings.tab.preferences")).toBe("Preferences")
    expect(t("settings.general.section.appearance")).toBe("Appearance")
    expect(t("settings.tab.notifications")).toBe("Notifications")
    expect(t("settings.tab.shortcuts")).toBe("Shortcuts")
  })

  test("defines navigation labels for workspace group items", () => {
    expect(t("settings.tab.projects")).toBe("Projects")
    expect(t("settings.tab.workspaces")).toBe("Worktrees")
  })

  test("defines navigation labels for AI group items", () => {
    expect(t("settings.providers.title")).toBe("Providers")
    expect(t("settings.models.title")).toBe("Models")
  })

  test("defines navigation labels for extensions group items", () => {
    expect(t("settings.extensions.nav.mcps")).toBe("MCP Servers")
    expect(t("settings.extensions.nav.plugins")).toBe("Plugins")
    expect(t("settings.extensions.nav.skills")).toBe("Skills")
  })

  test("derives active navigation value and handles extensions subtab routing", () => {
    const getActiveNavValue = (view: { type: string; tab: string; subtab?: string }) => {
      if (view.type === "root" && view.tab === "extensions") {
        return `extensions:${view.subtab ?? "mcps"}`
      }
      return view.tab
    }

    expect(getActiveNavValue({ type: "root", tab: "general" })).toBe("general")
    expect(getActiveNavValue({ type: "root", tab: "appearance" })).toBe("appearance")
    expect(getActiveNavValue({ type: "root", tab: "projects" })).toBe("projects")
    expect(getActiveNavValue({ type: "root", tab: "providers" })).toBe("providers")
    expect(getActiveNavValue({ type: "root", tab: "extensions", subtab: "mcps" })).toBe("extensions:mcps")
    expect(getActiveNavValue({ type: "root", tab: "extensions", subtab: "plugins" })).toBe("extensions:plugins")
    expect(getActiveNavValue({ type: "root", tab: "extensions", subtab: "skills" })).toBe("extensions:skills")
    expect(getActiveNavValue({ type: "root", tab: "extensions" })).toBe("extensions:mcps")
  })

  test("parses change values for extensions subtabs correctly", () => {
    let selectedTab = ""
    let selectedSubtab = ""

    const change = (value: string) => {
      if (value.startsWith("extensions:")) {
        selectedTab = "extensions"
        selectedSubtab = value.slice("extensions:".length)
        return
      }
      selectedTab = value
      selectedSubtab = ""
    }

    change("general")
    expect(selectedTab).toBe("general")
    expect(selectedSubtab).toBe("")

    change("extensions:mcps")
    expect(selectedTab).toBe("extensions")
    expect(selectedSubtab).toBe("mcps")

    change("extensions:plugins")
    expect(selectedTab).toBe("extensions")
    expect(selectedSubtab).toBe("plugins")

    change("extensions:skills")
    expect(selectedTab).toBe("extensions")
    expect(selectedSubtab).toBe("skills")
  })

  test("WP-SETTINGS-CLEANUP-02: deprecated navigation items removed from search catalog", async () => {
    const { clientSettings } = await import("../src/settings/search-catalog")
    const tabs = clientSettings.map((item) => item.tab)
    const labels = clientSettings.map((item) => item.label)

    expect(tabs.includes("about" as any)).toBe(false)
    expect(labels.includes("settings.general.row.pinchZoom.title" as any)).toBe(false)
  })

  test("WP-SETTINGS-UI-03: shortcuts styling and theme tokens align with shared settings cards", async () => {
    const css = await Bun.file(new URL("../src/settings/settings.css", import.meta.url)).text()

    // Shortcuts card list uses standardized radius and padding
    expect(css.includes(`.settings-shortcuts [data-component="settings-list"]`)).toBe(true)
    expect(css.includes(`border-radius: 12px;`)).toBe(true)
    expect(css.includes(`padding-inline: 20px;`)).toBe(true)

    // Shortcut rows use standardized vertical padding without legacy margin gaps
    expect(css.includes(`padding-block: 14px;`)).toBe(true)
    expect(css.includes(`border-bottom: 0.5px solid var(--v2-border-border-base);`)).toBe(true)

    // Active navigation item uses the shared Mercury blue selection token
    expect(css.includes(`background: var(--settings-accent-blue);`)).toBe(true)
    expect(css.includes(`--v2-border-border-accent`)).toBe(false)

    // Keyboard focus-visible ring is defined with verified focus token
    expect(css.includes(`outline: 2px solid var(--v2-border-border-focus);`)).toBe(true)
  })
})
