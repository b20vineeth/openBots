export type SettingsRootTab =
  | "profile"
  | "general"
  | "appearance"
  | "browser"
  | "environments"
  | "notifications"
  | "shortcuts"
  | "projects"
  | "providers"
  | "agents"
  | "extensions"
  | "servers"
  | "experimental"
  | "gui-extensions"
  | "about"

declare const extensionTab: unique symbol

/** A root page a GUI extension contributes; the value is its SettingsPage id. */
export type SettingsExtensionTab = string & { readonly [extensionTab]: true }

export type SettingsServerTab = "general" | "projects" | "providers" | "extensions"

export type SettingsProjectTab = "general" | "permissions" | "activity" | "skills"

type SettingsViewState = {
  target?: string
  subtab?: "mcps" | "plugins" | "skills" | "lsps"
  searchActivation?: number
  /** The environment variable whose details the Environments page shows. */
  variable?: string
}

type SettingsNestedView =
  | { type: "server"; server: string; tab: SettingsServerTab }
  | {
      type: "project"
      server: string
      /** The tracked directory, or empty when the project is addressed by ID because it has no folder. */
      project: string
      projectID?: string
      tab: SettingsProjectTab
      parent: "root" | "server"
    }

export type SettingsView = ({ type: "root"; tab: SettingsRootTab | SettingsExtensionTab } | SettingsNestedView) &
  SettingsViewState

/** A view of a page the host owns. */
export type SettingsHostView = ({ type: "root"; tab: SettingsRootTab } | SettingsNestedView) & SettingsViewState

export type SettingsTransientView = Pick<SettingsView, "target" | "searchActivation">

const rootTabs: Record<SettingsRootTab, true> = {
  profile: true,
  general: true,
  appearance: true,
  browser: true,
  environments: true,
  notifications: true,
  shortcuts: true,
  projects: true,
  providers: true,
  agents: true,
  extensions: true,
  servers: true,
  experimental: true,
  "gui-extensions": true,
  about: true,
}

const serverTabs: Record<SettingsServerTab, true> = {
  general: true,
  projects: true,
  providers: true,
  extensions: true,
}

const projectTabs: Record<SettingsProjectTab, true> = {
  general: true,
  permissions: true,
  activity: true,
  skills: true,
}

const subtabs: Record<NonNullable<SettingsView["subtab"]>, true> = {
  mcps: true,
  plugins: true,
  skills: true,
  lsps: true,
}

export function parseSettingsView(
  search: string,
  multipleServers: boolean,
  transient?: SettingsTransientView,
  extensionTabs?: ReadonlySet<string>,
): SettingsView {
  const params = new URLSearchParams(search)
  const requested = params.get("tab") ?? "general"
  // A sidebar item's own value (`extensions:skills`) is a valid deep link, so accept it as the page plus subtab.
  const composite = requested.startsWith("extensions:") ? requested.slice("extensions:".length) : undefined
  const tab = composite !== undefined && isSubtab(composite) ? "extensions" : requested
  const server = params.get("server")
  const project = params.get("project")
  const projectID = params.get("projectID")
  const variable = params.get("variable") ?? undefined
  const subtab = params.get("subtab")
  // The canonical `subtab` wins when both forms are present; otherwise the composite value names it.
  const requestedSubtab = subtab ?? composite
  const nested = requestedSubtab && isSubtab(requestedSubtab) && tab === "extensions" ? requestedSubtab : undefined

  // The Worktrees pages were removed everywhere and the project Extensions page before them, so a saved
  // route for any of them keeps its scope and opens General rather than dropping the whole screen.
  const projectTab = isProjectTab(tab) ? tab : tab === "workspaces" || tab === "extensions" ? "general" : undefined

  // A project with no source folder has no directory to carry, so its stable ID addresses the screen.
  if ((project || projectID) && server && projectTab) {
    return {
      type: "project",
      server,
      project: project ?? "",
      projectID: projectID ?? undefined,
      parent: multipleServers ? "server" : "root",
      tab: projectTab,
      subtab: nested,
      ...transient,
    }
  }

  // A saved server Worktrees route keeps the server instead of falling back to root General.
  if (!project && server && tab === "workspaces")
    return { type: "server", server, tab: "general", subtab: undefined, ...transient }

  if (!project && server && isServerTab(tab))
    return { type: "server", server, tab, subtab: nested === "lsps" ? undefined : nested, ...transient }

  // Only the Environments page has a details screen, so a stray parameter on another page is ignored.
  if (!project && !server && tab === "environments")
    return { type: "root", tab, subtab: undefined, variable, ...transient }

  if (!project && !server && isRootTab(tab))
    return { type: "root", tab, subtab: nested === "lsps" ? undefined : nested, ...transient }

  if (!project && !server && extensionTabs && isExtensionTab(tab, extensionTabs))
    return { type: "root", tab, subtab: undefined, ...transient }

  return { type: "root", tab: "general", ...transient }
}

export function settingsViewUrl(view: SettingsView) {
  const params = new URLSearchParams()

  if (view.type !== "root") params.set("server", view.server)

  if (view.type === "project" && view.project) params.set("project", view.project)

  if (view.type === "project" && view.projectID) params.set("projectID", view.projectID)

  if (view.tab !== "general") params.set("tab", view.tab)

  if (view.tab === "extensions" && view.subtab) params.set("subtab", view.subtab)

  if (view.type === "root" && view.tab === "environments" && view.variable) params.set("variable", view.variable)
  const search = params.toString()

  return search ? `/settings?${search}` : "/settings"
}

type RedirectServer = { key: string; connected: boolean; starting: boolean }

/** Where a server or project view must go when its server is gone, unreachable, or the only one. */
export function settingsViewRedirect(input: {
  view: SettingsView
  /** False while the saved, WSL, and SSH server lists load; a restored route waits for them. */
  loaded: boolean
  servers: readonly RedirectServer[]
}): { type: "back" } | { type: "server"; server: string } | { type: "root"; tab: SettingsRootTab } | undefined {
  const view = input.view

  if (view.type === "root" || !input.loaded) return
  const server = input.servers.find((item) => item.key === view.server)

  if (!server) return { type: "back" }

  // A starting WSL or SSH server connects shortly; only an unavailable one leaves the project page.
  if (view.type === "project" && !server.connected && !server.starting) return { type: "server", server: server.key }

  if (view.type === "server" && input.servers.length === 1)
    return { type: "root", tab: view.tab === "general" ? "servers" : view.tab }
}

export function isRootTab(value: string): value is SettingsRootTab {
  return Object.hasOwn(rootTabs, value)
}

/** Host tabs win over an extension page with the same id. */
export function isExtensionTab(value: string, tabs: ReadonlySet<string>): value is SettingsExtensionTab {
  return !isRootTab(value) && tabs.has(value)
}

export function isServerTab(value: string): value is SettingsServerTab {
  return Object.hasOwn(serverTabs, value)
}

export function isProjectTab(value: string): value is SettingsProjectTab {
  return Object.hasOwn(projectTabs, value)
}

function isSubtab(value: string): value is NonNullable<SettingsView["subtab"]> {
  return Object.hasOwn(subtabs, value)
}
