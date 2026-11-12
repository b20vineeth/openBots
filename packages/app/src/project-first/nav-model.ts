/** Pure navigation model for the compact rail, kept free of JSX so it can be unit tested directly. */

export type SidebarSection =
  | "home"
  | "scheduler"
  | "knowledge"
  | "skills"
  | "plugins"
  | "environment"
  | "settings"

/**
 * Every implemented destination, in the approved order. A group is separated from the next by a rule;
 * Profile is not a section because it is pinned below the whole list.
 */
export const sidebarGroups: readonly (readonly SidebarSection[])[] = [
  ["home"],
  ["scheduler", "knowledge"],
  ["skills", "plugins", "environment"],
  ["settings"],
]

export const sidebarSections: readonly SidebarSection[] = sidebarGroups.flat()

/** The part of a Settings view that decides which rail destination owns it. */
export type SettingsLocation = { readonly tab: string; readonly subtab?: string }

/**
 * Extensions is one Settings page with several entries: Skills and Plugins each own a rail
 * destination, and MCP servers stay inside Plugins. Environments is its own destination.
 */
export function sidebarSectionForSettings(location: SettingsLocation): SidebarSection {
  if (location.tab === "environments") return "environment"
  if (location.tab !== "extensions") return "settings"
  return location.subtab === "skills" ? "skills" : "plugins"
}

/**
 * The section that owns a route. Home owns the landing screen, projects, conversations, and the Task
 * Center, which keeps its route without a rail item of its own.
 */
export function sidebarSectionForPath(pathname: string, settings?: SettingsLocation): SidebarSection {
  if (settings) return sidebarSectionForSettings(settings)
  if (/^\/server\/[^/]+\/scheduler$/.test(pathname)) return "scheduler"
  if (/^\/server\/[^/]+\/knowledge$/.test(pathname)) return "knowledge"
  return "home"
}
