import { Tabs } from "@openbots/ui/tabs"
import { useDialog } from "@openbots/ui/context/dialog"
import {
  createEffect,
  createMemo,
  For,
  lazy,
  on,
  onCleanup,
  onMount,
  Show,
  Suspense,
  Switch,
  Match,
} from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import type { LocalProject } from "@/shell/state/layout"
import { AddServerMenu } from "@/servers/registry/add-menu"
import { DialogServer } from "@/servers/connect/dialog"
import { LocationProvider } from "@/workspaces/location"
import { SettingsProfile } from "./profile/profile"
import { SettingsGeneral } from "./general/general"
import { SettingsAppearance } from "./appearance/appearance"
import { SettingsBrowser } from "./browser/browser"
import { SettingsEnvironments } from "./environments/environments"
import { experimentalSettingsAvailable, SettingsExperimental } from "./experimental/experimental"
import { SettingsKeybinds } from "./keybinds/keybinds"
import { SettingsNotifications } from "./notifications/notifications"
import { SettingsProviders } from "./providers/providers"
import { SettingsAgents } from "./agents/agents"
import { SettingsServerGeneral } from "./servers/servers"
import { useSettingsServers, useSettingsServersLoaded, type SettingsServer } from "./servers/inventory"
import { SettingsProjects } from "./workspaces/projects"
import { SettingsExtensions } from "./providers/extensions"
import { SettingsAbout } from "./about/about"
import { SettingsServerDataScope } from "./server-scope"
import { matchSettingsProject } from "./servers/inventory"
import { SettingsNavigation, type SettingsNavGroup } from "./navigation"
import { extensionNavSubtab, settingsNavigation } from "./nav"
import { SettingsProjectGeneral } from "./workspaces/project"
import { SettingsProjectPermissions } from "./workspaces/project-permissions"
import { SettingsProjectActivity } from "./workspaces/project-activity"
import { ProjectSkills } from "./workspaces/project-skills"
import { useSettingsSurface } from "./surface"
import { settingsViewRedirect } from "./route"
import { pageIcons } from "./pages"
import { revealSettingsSearch } from "./search-reveal"
import { ExtensionSettingsPages } from "@/runtime/extension/settings-page-view"
import "@/settings/settings.css"

// Extension management is part of the shipped Settings screen. Developer-only diagnostics stay
// inside the page, gated by `import.meta.env.DEV`; the page itself is not.
const GuiExtensionsSettings = lazy(() =>
  import("@/runtime/extension/settings-page-dev").then((module) => ({ default: module.GuiExtensionsSettings })),
)

const rootClientTabs = [
  { value: "profile", icon: pageIcons.profile, label: "settings.tab.profile" },
  { value: "general", icon: pageIcons.general, label: "settings.general.section.general" },
  { value: "appearance", icon: pageIcons.appearance, label: "settings.general.section.appearance" },
  { value: "browser", icon: pageIcons.browser, label: "settings.browser.title" },
  { value: "environments", icon: pageIcons.environments, label: "settings.environments.nav" },
  { value: "notifications", icon: pageIcons.notifications, label: "settings.tab.notifications" },
  { value: "shortcuts", icon: pageIcons.shortcuts, label: "settings.tab.shortcuts" },
] as const

const serverTabs = [
  { value: "projects", icon: pageIcons.projects, label: "settings.tab.projects" },
  { value: "providers", icon: pageIcons.providers, label: "settings.providers.title" },
  { value: "extensions", icon: pageIcons.extensions, label: "settings.tab.extensions" },
] as const

const nestedServerTabs = [
  { value: "general", icon: pageIcons.servers, label: "settings.general.section.general" },
  ...serverTabs,
] as const

const nestedProjectTabs = [
  { value: "general", icon: pageIcons.projects, label: "settings.general.section.general" },
  { value: "permissions", icon: "lock", label: "project.settings.permissions.tab" },
  { value: "activity", icon: "bullet-list", label: "project.settings.activity.tab" },
  { value: "skills", icon: "post-skill", label: "project.settings.skills.tab" },
] as const

export function SettingsScreen() {
  const surface = useSettingsSurface()
  const dialog = useDialog()
  const servers = useSettingsServers()
  const loaded = useSettingsServersLoaded()
  const global = useGlobal()
  let root: HTMLDivElement | undefined
  let viewType = surface.view().type
  let activation = 0

  onMount(() => root?.focus({ preventScroll: true }))
  createEffect(() => {
    const next = surface.view().type

    if (next === viewType) return
    viewType = next
    queueMicrotask(() => {
      const target =
        surface.search.state.query.trim() && surface.search.state.expanded
          ? root?.querySelector<HTMLInputElement>(".settings-search input")
          : root

      target?.focus({ preventScroll: true })
    })
  })

  createEffect(
    on(
      () => [surface.view(), surface.search.state.selected] as const,
      ([view, selected]) => {
        if (
          !root ||
          !selected ||
          !view.searchActivation ||
          view.searchActivation !== surface.search.state.activation ||
          view.searchActivation === activation
        )
          return
        activation = view.searchActivation
        onCleanup(revealSettingsSearch(root, view))
      },
    ),
  )

  const connection = (key: string) => servers().find((item) => item.key === key)

  const project = (server: ServerConnection.Any, directory: string) => {
    const context = global.ensureServerCtx(server)
    // The route carries the directory from the project row (Windows backslashes), while stored rows use
    // forward slashes; a strict comparison left the whole project screen empty.
    const value =
      matchSettingsProject(context.projects.list(), directory) ??
      matchSettingsProject(context.sync.data.project, directory)

    return value ? { expanded: false, ...value } : undefined
  }

  const targetServer = createMemo(() => {
    const view = surface.view()

    if (view.type === "root") return undefined

    return connection(view.server)
  })

  const targetProject = createMemo(() => {
    const view = surface.view()
    const server = targetServer()

    if (view.type !== "project" || !server) return undefined
    const tracked = server.connection ? project(server.connection, view.project) : undefined

    if (tracked) return tracked
    // A project with no source folder has no tracked directory. Its stable ID addresses the screen, which
    // loads the rest of the record itself, so the menu opens the real screen instead of global settings.
    if (!view.projectID) return undefined

    return { id: view.projectID, worktree: view.project, expanded: false } satisfies LocalProject
  })

  createEffect(() => {
    const next = settingsViewRedirect({
      view: surface.view(),
      loaded: loaded(),
      servers: servers().map((item) => ({
        key: item.key,
        connected: !!item.connection,
        starting: item.source?.entry.state === "starting",
      })),
    })

    if (next?.type === "back") surface.back()

    if (next?.type === "server") surface.replaceServer(next.server)

    if (next?.type === "root") surface.open(next.tab)
  })

  return (
    <div
      ref={root}
      data-testid="settings-screen"
      class="settings-screen"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || dialog.active) return
        event.preventDefault()

        if (surface.view().type !== "root" && surface.search.back()) return

        if (surface.search.state.query.trim()) {
          surface.search.clear()

          return
        }

        // An open environment's details are one step above the list, so Escape leaves them first.
        if (surface.view().variable) {
          surface.variable(undefined)

          return
        }

        surface.back()
      }}
    >
      <Switch>
        <Match when={surface.view().type === "root"}>
          <RootSettings />
        </Match>
        <Match when={surface.view().type === "server"}>
          <Show when={targetServer()}>{(server) => <ServerSettings entry={server()} />}</Show>
        </Match>
        <Match when={surface.view().type === "project"}>
          <Show when={targetServer()?.connection} keyed>
            {(server) => (
              <Show when={targetProject()}>{(project) => <ProjectSettings server={server} project={project()} />}</Show>
            )}
          </Show>
        </Match>
      </Switch>
    </div>
  )
}

function RootSettings() {
  const language = useLanguage()
  const dialog = useDialog()
  const surface = useSettingsSurface()
  const inventory = useSettingsServers()
  const loaded = useSettingsServersLoaded()
  const platform = usePlatform()

  const singleEntry = createMemo(() => (inventory().length === 1 ? inventory()[0] : undefined))
  const single = createMemo(() => singleEntry()?.connection)
  const multiple = createMemo(() => inventory().length > 1)

  // Desktop builds manage the GUI extensions of this window.
  const guiExtensions = platform.platform === "desktop"
  createEffect(() => {
    const view = surface.view()

    if (view.type !== "root") return

    if (view.tab === "experimental" && !experimentalSettingsAvailable) surface.open("general")

    if (view.tab === "gui-extensions" && !guiExtensions) surface.open("general")

    // The extensions page reads one connected server. Without it there is no panel to render, so the page
    // would sit empty; General is where the nav item is disabled from.
    if (view.tab === "extensions" && !single()) surface.open("general")

    if (view.tab === "agents" && !single()) surface.open("general")

    if (view.tab === "environments" && !single()) surface.open("general")
  })

  const addServer = () =>
    void dialog.push(() => (
      <DialogServer mode="add" onSave={(server) => surface.openServer(ServerConnection.key(server))} />
    ))

  const groups = createMemo<SettingsNavGroup[]>(() => [
    {
      label: language.t("settings.group.general"),
      items: [
        ...rootClientTabs.map((item) => ({
          ...item,
          label: language.t(item.label),
          disabled: item.value === "environments" && !single(),
        })),
        ...surface.extensions.pages().map((item) => ({
          value: item.value.id,
          icon: item.value.icon ?? pageIcons.extensions,
          label: item.value.title,
        })),
      ],
    },
    {
      label: language.t("settings.group.ai"),
      items: [
        { value: "providers", icon: pageIcons.providers, label: language.t("settings.providers.title"), disabled: !single() },
        { value: "agents", icon: pageIcons.agents, label: language.t("settings.tab.agents"), disabled: !single() },
      ],
    },
    // With several servers the extension pages are authorized per server, so the root lists them as a scope
    // to open instead of leaving the three items disabled with no way to reach the server that serves them.
    ...(multiple()
      ? [
          {
            items: inventory().map((entry) => ({
              value: `server:${entry.key}`,
              icon: pageIcons.servers,
              label: entry.name,
            })),
          },
        ]
      : []),
    {
      label: language.t("settings.group.extensions"),
      items: [
        // Installed extension management is local to this window and needs no connected server.
        { value: "gui-extensions", icon: pageIcons.extensions, label: language.t("settings.guiExtensions.title") },
        // The extensions page reads the connected server, so these need one; they open the subtab named here.
        { value: "extensions:mcps", icon: "mcp", label: language.t("settings.extensions.nav.mcps"), disabled: !single() },
        {
          value: "extensions:plugins",
          icon: "cube",
          label: language.t("settings.extensions.nav.plugins"),
          disabled: !single(),
        },
        {
          value: "extensions:skills",
          icon: "post-skill",
          label: language.t("settings.extensions.nav.skills"),
          disabled: !single(),
        },
      ],
    },
  ])

  createEffect(() => {
    const view = surface.view()

    if (view.type !== "root" || !loaded() || !multiple()) return

    if (["providers", "extensions", "servers"].includes(view.tab)) surface.open("general")
  })

  createEffect(() => {
    const view = surface.view()

    // Projects is no longer a global Settings page: project settings open from the chat sidebar, so a
    // restored or bookmarked Projects route goes to a page that exists instead of an empty one.
    if (view.type === "root" && view.tab === "projects") surface.open("general")
  })

  const change = (value: string) => {
    if (value.startsWith("server:")) {
      surface.openServer(value.slice("server:".length))

      return
    }

    if (value.startsWith("extensions:")) {
      const subtab = extensionNavSubtab(value)
      if (subtab) surface.select("extensions", subtab)

      return
    }

    surface.select(value)
  }

  const navigation = () => settingsNavigation(surface.view())

  return (
    <SettingsNavigation
      value={navigation().value}
      selected={navigation().selected}
      groups={groups()}
      backLabel={language.t("settings.backToApp")}
      onBack={() => surface.close()}
      onChange={change}
      loading={() => !loaded()}
      mobileAction={multiple() ? <AddServerMenu compact onAddServer={addServer} /> : undefined}
    >
      <Tabs.Content value="profile" class="settings-panel">
        <SettingsProfile />
      </Tabs.Content>
      <Tabs.Content value="general" class="settings-panel">
        <SettingsGeneral />
      </Tabs.Content>
      <Tabs.Content value="appearance" class="settings-panel">
        <SettingsAppearance />
      </Tabs.Content>
      <Tabs.Content value="browser" class="settings-panel">
        <SettingsBrowser />
      </Tabs.Content>
      <Tabs.Content value="notifications" class="settings-panel">
        <SettingsNotifications />
      </Tabs.Content>
      <Tabs.Content value="shortcuts" class="settings-panel">
        <SettingsKeybinds active={surface.view().tab === "shortcuts"} />
      </Tabs.Content>
      <ExtensionSettingsPages />
      <Tabs.Content value="experimental" class="settings-panel">
        <SettingsExperimental />
      </Tabs.Content>
      {guiExtensions && (
        <Tabs.Content value="gui-extensions" class="settings-panel">
          <Suspense>
            <GuiExtensionsSettings />
          </Suspense>
        </Tabs.Content>
      )}
      <Tabs.Content value="about" class="settings-panel settings-about">
        <SettingsAbout active={surface.view().tab === "about"} />
      </Tabs.Content>
      <Show when={single()} keyed>
        {(server) => (
          <SettingsServerDataScope server={server}>
            <Tabs.Content value="environments" class="settings-panel">
              <SettingsEnvironments />
            </Tabs.Content>
            <Tabs.Content value="providers" class="settings-panel">
              <SettingsProviders directory={undefined} />
            </Tabs.Content>
            <Tabs.Content value="agents" class="settings-panel">
              <SettingsAgents />
            </Tabs.Content>
            {/* One panel per sidebar item. The page reads the server context, so it lives inside this scope,
                and each panel's value is its own trigger's, so the collection selection cannot reset. */}
            <For each={["mcps", "plugins", "skills"] as const}>
              {(subtab) => (
                <Tabs.Content value={`extensions:${subtab}`} class="settings-panel">
                  <SettingsExtensions subtab={subtab} />
                </Tabs.Content>
              )}
            </For>
          </SettingsServerDataScope>
        )}
      </Show>
      <Show when={singleEntry()}>
        {(entry) => (
          <Tabs.Content value="servers" class="settings-panel">
            <SettingsServerGeneral entry={entry()} onAddServer={addServer} />
          </Tabs.Content>
        )}
      </Show>
    </SettingsNavigation>
  )
}

function ServerSettings(props: { entry: SettingsServer }) {
  const language = useLanguage()
  const surface = useSettingsSurface()
  const loaded = useSettingsServersLoaded()

  const groups = createMemo<SettingsNavGroup[]>(() => [
    {
      items: nestedServerTabs.map((item) => ({
        ...item,
        label: item.value === "general" ? props.entry.name : language.t(item.label),
        disabled: item.value !== "general" && !props.entry.connection,
      })),
    },
  ])

  createEffect(() => {
    if (!props.entry.connection && surface.view().tab !== "general") surface.select("general")
  })

  return (
    <SettingsNavigation
      value={surface.view().tab}
      groups={groups()}
      backLabel={language.t("settings.backToSettings")}
      onBack={() => surface.back()}
      onChange={(value) => surface.select(value)}
      loading={() => !loaded()}
    >
      <Tabs.Content value="general" class="settings-panel">
        <SettingsServerGeneral
          entry={props.entry}
          nested
          onServerChange={(server) => surface.replaceServer(ServerConnection.key(server))}
        />
      </Tabs.Content>
      <Show when={props.entry.connection} keyed>
        {(server) => (
          <SettingsServerDataScope server={server}>
            <Tabs.Content value="projects" class="settings-panel">
              <SettingsProjects
                server={server}
                active={surface.view().tab === "projects"}
                onOpenProject={(project) =>
                  surface.openProject({
                    server: props.entry.key,
                    project: project.worktree,
                    back: "projects",
                  })
                }
              />
            </Tabs.Content>
            <Tabs.Content value="providers" class="settings-panel">
              <SettingsProviders directory={undefined} />
            </Tabs.Content>
            {/* A server scope has one `extensions` trigger, so the page renders once and owns its own subtabs. */}
            <Tabs.Content value="extensions" class="settings-panel">
              <SettingsExtensions subtab={surface.view().subtab} />
            </Tabs.Content>
          </SettingsServerDataScope>
        )}
      </Show>
    </SettingsNavigation>
  )
}

function ProjectSettings(props: { server: ServerConnection.Any; project: LocalProject }) {
  const language = useLanguage()
  const surface = useSettingsSurface()

  const groups: SettingsNavGroup[] = [
    {
      items: nestedProjectTabs.map((item) => ({
        ...item,
        label: language.t(item.label),
      })),
    },
  ]

  // `back` only exists when the project screen was opened from a server's Projects page.
  const fromProjects = () => surface.projectBack() === "projects"

  return (
    <SettingsServerDataScope server={props.server} directory={props.project.worktree || undefined}>
      <LocationProvider directory={props.project.worktree}>
        <SettingsNavigation
          value={surface.view().tab}
          groups={groups}
          // Opened from the chat, the project screen has no back control at all: the application rail
          // returns to the chat workspace. Only a server's Projects list is left through `back`.
          backLabel={fromProjects() ? language.t("settings.backToProjects") : undefined}
          onBack={fromProjects() ? () => surface.back() : undefined}
          onChange={(value) => surface.select(value)}
        >
          <Tabs.Content value="general" class="settings-panel">
            <SettingsProjectGeneral
              server={props.server}
              project={props.project}
              onOpenServer={() => surface.replaceServer(ServerConnection.key(props.server))}
              onClose={() => surface.back()}
            />
          </Tabs.Content>
          <Tabs.Content value="permissions" class="settings-panel">
            <SettingsProjectPermissions server={props.server} project={props.project} />
          </Tabs.Content>
          <Tabs.Content value="activity" class="settings-panel">
            <SettingsProjectActivity server={props.server} project={props.project} />
          </Tabs.Content>
          <Tabs.Content value="skills" class="settings-panel">
            <ProjectSkills server={props.server} project={props.project} />
          </Tabs.Content>
        </SettingsNavigation>
      </LocationProvider>
    </SettingsServerDataScope>
  )
}
