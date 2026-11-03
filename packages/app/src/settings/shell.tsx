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
  type Accessor,
} from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useLayout } from "@/shell/state/layout"
import { useTabs } from "@/shell/tabs/tabs"
import { useGlobal, useServerCtx } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import type { LocalProject } from "@/shell/state/layout"
import { useServerCollectionController } from "@/servers/registry/controller"
import { AddServerMenu } from "@/servers/registry/add-menu"
import { DialogServer } from "@/servers/connect/dialog"
import { LocationProvider } from "@/workspaces/location"
import { SettingsGeneral } from "./general/general"
import { SettingsAppearance } from "./appearance/appearance"
import { experimentalSettingsAvailable, SettingsExperimental } from "./experimental/experimental"
import { SettingsKeybinds } from "./keybinds/keybinds"
import { SettingsNotifications } from "./notifications/notifications"
import { SettingsProviders } from "./providers/providers"
import { SettingsServerGeneral } from "./servers/servers"
import { useSettingsServers, useSettingsServersLoaded, type SettingsServer } from "./servers/inventory"
import { SettingsWorkspaces } from "./workspaces/workspaces"
import { useWorkspacesPrefetch } from "./workspaces/queries"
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
import { ProjectSettingsExtensions } from "./workspaces/project-extensions"
import { useSettingsSurface } from "./surface"
import { settingsViewRedirect } from "./route"
import { pageIcons } from "./pages"
import { revealSettingsSearch } from "./search-reveal"
import { ExtensionSettingsPages } from "@/runtime/extension/settings-page-view"
import "@/settings/settings.css"

const GuiExtensionsSettings = import.meta.env.DEV
  ? lazy(() =>
      import("@/runtime/extension/settings-page-dev").then((module) => ({ default: module.GuiExtensionsSettings })),
    )
  : undefined

const rootClientTabs = [
  { value: "general", icon: pageIcons.general, label: "settings.general.section.general" },
  { value: "appearance", icon: pageIcons.appearance, label: "settings.general.section.appearance" },
  { value: "notifications", icon: pageIcons.notifications, label: "settings.tab.notifications" },
  { value: "shortcuts", icon: pageIcons.shortcuts, label: "settings.tab.shortcuts" },
] as const

const serverTabs = [
  { value: "projects", icon: pageIcons.projects, label: "settings.tab.projects" },
  { value: "workspaces", icon: pageIcons.workspaces, label: "settings.tab.workspaces" },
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
  { value: "workspaces", icon: pageIcons.workspaces, label: "settings.tab.workspaces" },
  { value: "extensions", icon: pageIcons.extensions, label: "settings.tab.extensions" },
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
  const layout = useLayout()
  const tabs = useTabs()
  const servers = useServerCollectionController()
  const inventory = useSettingsServers()
  const loaded = useSettingsServersLoaded()
  const platform = usePlatform()

  const [state, setState] = createStore<{ worktreeFilterReset: number }>({
    worktreeFilterReset: 0,
  })

  const list = servers.collection.items
  const singleEntry = createMemo(() => (inventory().length === 1 ? inventory()[0] : undefined))
  const single = createMemo(() => singleEntry()?.connection)
  const prefetchWorkspaces = useWorkspacesPrefetch(single)
  const multiple = createMemo(() => inventory().length > 1)

  const sourceServer = createMemo(() => {
    const route = surface.route()

    if (route.type === "session") return connectionFor(list(), route.server)

    if (route.type === "draft") {
      const draft = tabs.store.find((item) => item.type === "draft" && item.draftID === route.draftID)

      return connectionFor(list(), draft?.server)
    }

    return connectionFor(list(), layout.home.selection().server)
  })

  const sourceDirectory = useSettingsDirectory(sourceServer)
  // Development builds list the built-in GUI extensions of this window.
  const guiExtensions = !!GuiExtensionsSettings && platform.platform === "desktop"
  createEffect(() => {
    const view = surface.view()

    if (view.type !== "root") return

    if (view.tab === "experimental" && !experimentalSettingsAvailable) surface.open("general")

    if (view.tab === "gui-extensions" && !guiExtensions) surface.open("general")

    // The extensions page reads one connected server. Without it there is no panel to render, so the page
    // would sit empty; General is where the nav item is disabled from.
    if (view.tab === "extensions" && !single()) surface.open("general")
  })

  const addServer = () =>
    void dialog.push(() => (
      <DialogServer mode="add" onSave={(server) => surface.openServer(ServerConnection.key(server))} />
    ))

  const groups = createMemo<SettingsNavGroup[]>(() => [
    {
      label: language.t("settings.group.general"),
      items: [
        ...rootClientTabs.map((item) => ({ ...item, label: language.t(item.label) })),
        ...surface.extensions.pages().map((item) => ({
          value: item.value.id,
          icon: item.value.icon ?? pageIcons.extensions,
          label: item.value.title,
        })),
      ],
    },
    {
      label: language.t("settings.group.workspace"),
      items: [
        {
          value: "workspaces",
          icon: pageIcons.workspaces,
          label: language.t("settings.tab.workspaces"),
          disabled: !single(),
          onPrefetch: prefetchWorkspaces,
        },
      ],
    },
    {
      label: language.t("settings.group.ai"),
      items: [
        { value: "providers", icon: pageIcons.providers, label: language.t("settings.providers.title"), disabled: !single() },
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

    if (["workspaces", "providers", "extensions", "servers"].includes(view.tab)) surface.open("general")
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

    if (value === "workspaces") setState("worktreeFilterReset", (current) => current + 1)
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
      <Tabs.Content value="general" class="settings-panel">
        <SettingsGeneral />
      </Tabs.Content>
      <Tabs.Content value="appearance" class="settings-panel">
        <SettingsAppearance />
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
      {GuiExtensionsSettings && guiExtensions && (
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
            <Tabs.Content value="workspaces" class="settings-panel">
              <SettingsWorkspaces
                activeDirectory={sourceServer() === server ? sourceDirectory() : undefined}
                resetProjectFilter={() => state.worktreeFilterReset}
              />
            </Tabs.Content>
            <Tabs.Content value="providers" class="settings-panel">
              <SettingsProviders directory={undefined} />
            </Tabs.Content>
            {/* One panel per sidebar item. The page reads the server context, so it lives inside this scope,
                and each panel's value is its own trigger's, so the collection selection cannot reset. */}
            <For each={["mcps", "plugins", "skills"] as const}>
              {(subtab) => (
                <Tabs.Content value={`extensions:${subtab}`} class="settings-panel">
                  <SettingsExtensions subtab={subtab} onSubtab={(value) => surface.subtab(value)} />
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
  const activeDirectory = useSettingsDirectory(() => props.entry.connection)
  const prefetchWorkspaces = useWorkspacesPrefetch(() => props.entry.connection)

  const [state, setState] = createStore<{ worktreeFilterReset: number }>({
    worktreeFilterReset: 0,
  })

  const groups = createMemo<SettingsNavGroup[]>(() => [
    {
      items: nestedServerTabs.map((item) => ({
        ...item,
        label: item.value === "general" ? props.entry.name : language.t(item.label),
        disabled: item.value !== "general" && !props.entry.connection,
        onPrefetch: item.value === "workspaces" ? prefetchWorkspaces : undefined,
      })),
    },
  ])

  createEffect(() => {
    if (!props.entry.connection && surface.view().tab !== "general") surface.select("general")
  })

  const change = (value: string) => {
    if (value === "workspaces") setState("worktreeFilterReset", (current) => current + 1)
    surface.select(value)
  }

  return (
    <SettingsNavigation
      value={surface.view().tab}
      groups={groups()}
      backLabel={language.t("settings.backToSettings")}
      onBack={() => surface.back()}
      onChange={change}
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
            <Tabs.Content value="workspaces" class="settings-panel">
              <SettingsWorkspaces
                activeDirectory={activeDirectory()}
                resetProjectFilter={() => state.worktreeFilterReset}
              />
            </Tabs.Content>
            <Tabs.Content value="providers" class="settings-panel">
              <SettingsProviders directory={undefined} />
            </Tabs.Content>
            {/* A server scope has one `extensions` trigger, so the page renders once and owns its own subtabs. */}
            <Tabs.Content value="extensions" class="settings-panel">
              <SettingsExtensions subtab={surface.view().subtab} onSubtab={(value) => surface.subtab(value)} />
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
  const activeDirectory = useSettingsDirectory(() => props.server)

  const prefetchWorkspaces = useWorkspacesPrefetch(
    () => props.server,
    () => props.project.id,
  )

  const groups: SettingsNavGroup[] = [
    {
      items: nestedProjectTabs.map((item) => ({
        ...item,
        label: language.t(item.label),
        onPrefetch: item.value === "workspaces" ? prefetchWorkspaces : undefined,
      })),
    },
  ]

  return (
    <SettingsServerDataScope server={props.server} directory={props.project.worktree || undefined}>
      <LocationProvider directory={props.project.worktree}>
        <SettingsNavigation
          value={surface.view().tab}
          groups={groups}
          backLabel={language.t(surface.projectBack() === "projects" ? "settings.backToProjects" : "settings.backToChat")}
          onBack={() => surface.back()}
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
          <Tabs.Content value="workspaces" class="settings-panel">
            <SettingsWorkspaces projectID={props.project.id} activeDirectory={activeDirectory()} />
          </Tabs.Content>
          <Tabs.Content value="extensions" class="settings-panel">
            <ProjectSettingsExtensions subtab={surface.view().subtab} onSubtab={(value) => surface.subtab(value)} />
          </Tabs.Content>
        </SettingsNavigation>
      </LocationProvider>
    </SettingsServerDataScope>
  )
}

function connectionFor(list: readonly ServerConnection.Any[], key: string | undefined) {
  return list.find((item) => ServerConnection.key(item) === key)
}

function useSettingsDirectory(server: Accessor<ServerConnection.Any | undefined>) {
  const surface = useSettingsSurface()
  const tabs = useTabs()
  const serverCtx = useServerCtx(server)

  return createMemo(() => {
    const current = server()

    if (!current) return undefined
    const key = ServerConnection.key(current)
    const route = surface.route()

    if (route.type === "session" && route.server === key)
      return serverCtx()?.data.session.get(route.sessionId)?.location.directory

    if (route.type !== "draft") return undefined
    const draft = tabs.store.find((item) => item.type === "draft" && item.draftID === route.draftID)

    return draft?.type === "draft" && draft.server === key ? draft.directory : undefined
  })
}
