import type { SettingsView } from "./route"

const extensionSubtabs = ["mcps", "plugins", "skills"] as const

/**
 * The extension subtab a dedicated sidebar item stands for. MCP Servers, Plugins, and Skills are separate
 * navigation entries but render the shared `extensions` page, so `extensions:mcps` names both the highlighted
 * item and the subtab that page opens.
 */
export function extensionNavSubtab(value: string): SettingsView["subtab"] | undefined {
  if (!value.startsWith("extensions:")) return
  return extensionSubtabs.find((subtab) => subtab === value.slice("extensions:".length))
}

/**
 * The tab collection's value and the navigation item it highlights.
 *
 * The extensions page is one page with three sidebar items. The collection must be given a value that a
 * `Tabs.Trigger` also carries: given only the parent page (`extensions`), no trigger matches, so the collection
 * resets to its first item and navigation jumps to General. Each subtab therefore owns both a trigger
 * (`extensions:skills`) and a panel of the same value, which renders the page at that subtab.
 */
export function settingsNavigation(view: SettingsView) {
  // Only the scopes whose navigation lists the extension items can select one of them; a project keeps its own
  // `extensions` trigger and the page it renders.
  if (view.tab === "extensions" && view.type !== "project") {
    const value = `extensions:${view.subtab ?? "mcps"}`

    return { value, selected: value }
  }

  return { value: view.tab, selected: view.tab }
}
