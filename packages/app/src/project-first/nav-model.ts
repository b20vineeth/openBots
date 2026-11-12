/** Pure navigation model for the compact rail, kept free of JSX so it can be unit tested directly. */

export type SidebarSection = "home" | "projects" | "scheduler" | "knowledge" | "tasks" | "extensions" | "settings"

/**
 * Destinations the application actually implements, in rail order. A group is separated from the next
 * by a rule, so the rail reads as short task groups instead of one undifferentiated stack.
 */
export const sidebarGroups: readonly (readonly SidebarSection[])[] = [
  ["home", "projects"],
  ["scheduler", "knowledge"],
  ["extensions"],
]

export const sidebarSections: readonly SidebarSection[] = [...sidebarGroups.flat(), "settings"]

/** The tab that makes the Extensions destination active; every other Settings page is Settings. */
export const EXTENSIONS_TAB = "extensions"

/**
 * The section that owns a route. Settings is a surface over whatever screen opened it, so it wins
 * whenever it is open, except on Extensions, which the rail addresses as its own destination.
 */
export function sidebarSectionForPath(pathname: string, settingsTab?: string): SidebarSection {
  if (settingsTab) return settingsTab === EXTENSIONS_TAB ? "extensions" : "settings"
  if (/^\/server\/[^/]+\/scheduler$/.test(pathname)) return "scheduler"
  if (/^\/server\/[^/]+\/knowledge$/.test(pathname)) return "knowledge"
  // The Task Center keeps its route but no longer has a rail item of its own.
  if (/^\/server\/[^/]+\/tasks$/.test(pathname)) return "tasks"
  // A chat or project screen keeps Projects selected; everything else is the Home screen.
  return pathname === "/new-session" || /^\/server\/[^/]+\/(session|project)\//.test(pathname) ? "projects" : "home"
}
