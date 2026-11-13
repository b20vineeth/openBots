import { useLocation, useNavigate } from "@solidjs/router"
import { batch, createEffect, on } from "solid-js"
import { createStore } from "solid-js/store"
import { createSimpleContext } from "@openbots/ui/context"
import { useLayout, type LayoutRoute } from "@/shell/state/layout"
import { useCommand } from "@/shell/commands/command"
import { createSettingsPages } from "@/runtime/extension/settings-pages"
import { useSettingsServers } from "./servers/inventory"
import {
  isExtensionTab,
  isProjectTab,
  isRootTab,
  isServerTab,
  parseSettingsView,
  settingsViewUrl,
  type SettingsExtensionTab,
  type SettingsProjectTab,
  type SettingsRootTab,
  type SettingsServerTab,
  type SettingsTransientView,
  type SettingsView,
} from "./route"

export type {
  SettingsExtensionTab,
  SettingsHostView,
  SettingsProjectTab,
  SettingsRootTab,
  SettingsServerTab,
  SettingsView,
} from "./route"

export const {
  use: useSettingsSurface,
  peek: peekSettingsSurface,
  provider: SettingsSurfaceProvider,
} = createSimpleContext({
  name: "SettingsSurface",
  gate: false,
  init: () => {
    const navigate = useNavigate()
    const layout = useLayout()
    const command = useCommand()
    const servers = useSettingsServers()

    const location = useLocation<{
      settings?: { route: Exclude<LayoutRoute, { type: "settings" }>; view?: SettingsTransientView }
    }>()

    const extensions = createSettingsPages()
    const open = () => layout.route().type === "settings"
    const source = () => location.state?.settings?.route ?? { type: "home" as const }

    const view = () =>
      parseSettingsView(location.search, servers().length > 1, location.state?.settings?.view, extensions.tabs())

    const [search, setSearch] = createStore<{
      query: string
      origin: SettingsView | undefined
      selected: string
      highlighted: string
      scrollTop: number
      activation: number
      expanded: boolean
    }>({
      query: "",
      origin: undefined,
      selected: "",
      highlighted: "",
      scrollTop: 0,
      activation: 0,
      expanded: true,
    })

    // The page a project screen returns to. The chat sidebar opens it directly, while a server's Projects
    // page opens it from that list, so back must not always be the same destination.
    const [navigation, setNavigation] = createStore<{ projectBack: "chat" | "projects" }>({ projectBack: "chat" })

    let focus: HTMLElement | undefined

    const show = (view: SettingsView) => {
      const route = layout.route()

      if (route.type !== "settings" && document.activeElement instanceof HTMLElement) focus = document.activeElement
      navigate(settingsViewUrl(view), {
        replace: route.type === "settings",
        state: {
          settings: {
            route: route.type === "settings" ? source() : route,
            view: { target: view.target, searchActivation: view.searchActivation },
          },
        },
      })
    }

    createEffect(
      on(
        open,
        (value) => {
          if (value) return
          setSearch({ query: "", origin: undefined, selected: "", highlighted: "", scrollTop: 0, expanded: true })
          setNavigation("projectBack", "chat")

          if (focus?.isConnected) focus.focus({ preventScroll: true })
          focus = undefined
        },
        { defer: true },
      ),
    )

    return {
      active: open,
      route: source,
      view,
      extensions,
      search: {
        state: search,
        input(query: string) {
          if (!search.query.trim() && query.trim()) setSearch("origin", { ...view(), target: undefined })
          setSearch({ query, highlighted: "", scrollTop: 0, expanded: true })

          if (!query.trim()) setSearch({ selected: "", origin: undefined })
        },
        expand() {
          setSearch("expanded", true)
        },
        highlight(id: string) {
          setSearch("highlighted", id)
        },
        scroll(scrollTop: number) {
          setSearch("scrollTop", scrollTop)
        },
        open(destination: SettingsView, id: string) {
          batch(() => {
            show({ ...destination, searchActivation: search.activation + 1 })
            setSearch({ selected: id, highlighted: id, expanded: false, activation: search.activation + 1 })
          })
        },
        clear() {
          setSearch({ query: "", selected: "", highlighted: "", scrollTop: 0, origin: undefined, expanded: true })
        },
        back() {
          if (!search.query.trim() || !search.selected || !search.origin) return false
          show(search.origin)
          setSearch({ selected: "", expanded: true })

          return true
        },
      },
      open(tab: SettingsRootTab | SettingsExtensionTab = "general") {
        show({ type: "root", tab })
      },
      openServer(server: string, tab: SettingsServerTab = "general") {
        show({ type: "server", server, tab })
      },
      replaceServer(server: string, tab: SettingsServerTab = "general") {
        show({ type: "server", server, tab })
      },
      openProject(input: {
        server: string
        project: string
        /** The project's stable ID, which also addresses a project that has no source folder. */
        projectID?: string
        tab?: SettingsProjectTab
        back?: "chat" | "projects"
      }) {
        setNavigation("projectBack", input.back ?? "chat")
        show({
          type: "project",
          server: input.server,
          project: input.project,
          projectID: input.projectID,
          parent: servers().length > 1 ? "server" : "root",
          tab: input.tab ?? "general",
        })
      },
      projectBack: () => navigation.projectBack,
      select(tab: string, subtab?: SettingsView["subtab"]) {
        const current = view()

        const next: SettingsView =
          current.type === "root" && (isRootTab(tab) || isExtensionTab(tab, extensions.tabs()))
            ? { ...current, tab }
            : current.type === "server" && isServerTab(tab)
              ? { ...current, tab }
              : current.type === "project" && isProjectTab(tab)
                ? { ...current, tab }
                : current

        show({ ...next, target: undefined, variable: undefined, subtab: next.tab === "extensions" ? subtab : undefined })
      },
      subtab(subtab: SettingsView["subtab"]) {
        show({ ...view(), subtab, target: undefined, variable: undefined })
      },
      /** Opens one environment's details, or returns to the list when no id is given. */
      variable(variable?: string) {
        show({ ...view(), variable, target: undefined })
      },
      back() {
        const current = view()

        if (current.type === "root") {
          command.trigger("common.goBack")

          return
        }

        // A project screen returns to whatever opened it. Global Settings no longer lists projects, so the
        // chat sidebar is the usual origin; a server's Projects page keeps returning to that list.
        if (current.type === "project") {
          if (navigation.projectBack === "projects") {
            show(
              current.parent === "server"
                ? { type: "server", server: current.server, tab: "projects" }
                : { type: "root", tab: "projects" },
            )

            return
          }

          command.trigger("common.goBack")

          return
        }

        show({ type: "root", tab: "general" })
      },
      close() {
        if (open()) command.trigger("common.goBack")
      },
    }
  },
})
