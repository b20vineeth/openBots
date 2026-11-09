/** Pure navigation model for the compact rail, kept free of JSX so it can be unit tested directly. */

export type SidebarSection =
  | "home"
  | "projects"
  | "history"
  | "agents"
  | "skills"
  | "scheduler"
  | "plugins"
  | "environments"
  | "settings"

export const sidebarSections: readonly SidebarSection[] = [
  "home",
  "projects",
  "history",
  "agents",
  "skills",
  "scheduler",
  "plugins",
  "environments",
  "settings",
]

/** Sections whose screen does not exist in this build. They stay visible and explain themselves. */
export const unavailableSections: ReadonlySet<SidebarSection> = new Set(["agents", "scheduler", "environments"])

export function sidebarSectionForPath(pathname: string, settings: boolean): SidebarSection {
  if (settings) return "settings"
  // A chat or project screen keeps Projects selected; everything else is the Home screen.
  return /^\/server\/[^/]+\/(session|project)\//.test(pathname) || pathname === "/new-session" ? "projects" : "home"
}
