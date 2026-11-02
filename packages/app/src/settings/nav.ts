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
 * Splits the rendered page from the highlighted navigation item. `Tabs` mounts only the `Tabs.Content` whose
 * value matches, so `value` stays the parent page (`extensions`) and `selected` names the extension item.
 * Passing the extension item as the tab value is what left the panel blank.
 */
export function settingsNavigation(view: SettingsView) {
  const selected = view.type === "root" && view.tab === "extensions" ? `extensions:${view.subtab ?? "mcps"}` : view.tab

  return { value: view.tab, selected }
}
