import type { SettingsView } from "./route"

const extensionSubtabs = ["mcps", "plugins", "skills"] as const

/**
 * The extension subtab a dedicated sidebar item stands for. MCP Servers, Plugins, and Skills are separate
 * navigation entries but render the shared `extensions` page, so `extensions:mcps` names both the highlighted
 * item and the subtab that page opens.
 */
export function extensionNavSubtab(value: string): SettingsView["subtab"] | undefined {
  return extensionSubtabs.find((subtab) => `extensions:${subtab}` === value)
}

/**
 * The tab collection's value and the navigation item it highlights.
 *
 * The extensions page is one page with three sidebar items. The collection must be given a value that a
 * `Tabs.Trigger` also carries: given only the parent page (`extensions`), no trigger matches, so the collection
 * resets to its first item and navigation jumps to General. Each root subtab therefore owns both a trigger
 * (`extensions:skills`) and a panel of the same value, which renders the page at that subtab.
 *
 * A server or project scope has a single `extensions` trigger and renders the page once, letting it own its
 * subtabs, so those scopes keep the plain page value.
 */
export function settingsNavigation(view: SettingsView) {
  if (view.tab === "extensions" && view.type === "root") {
    const value = `extensions:${view.subtab ?? "mcps"}`

    return { value, selected: value }
  }

  return { value: view.tab, selected: view.tab }
}
