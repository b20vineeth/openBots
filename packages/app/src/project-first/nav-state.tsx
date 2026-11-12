import { useLocation, useNavigate } from "@solidjs/router"
import { createEffect, createSignal } from "solid-js"
import { createSimpleContext } from "@openbots/ui/context"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useLayout } from "@/shell/state/layout"
import { knowledgeHref, projectHref, schedulerHref, tasksHref } from "@/shell/routes/session"
import { useSettingsCommand } from "@/settings/command"
import { settingsViewUrl } from "@/settings/route"
import { useSettingsSurface } from "@/settings/surface"
import { taskCenterServerKey } from "@/task-center/target"
import { useSidebarCollapse } from "./collapse-context"
import { NavigationRail } from "./nav-rail"
import { sidebarSectionForPath, type SidebarSection } from "./nav-model"

/**
 * Route-derived navigation shared by the shell's rail.
 *
 * The rail belongs to the shell rather than to any one sidebar, so the selection has exactly one owner:
 * Settings is a surface over whatever screen opened it and always wins, except on Extensions.
 */
export const { use: useAppNavigation, provider: AppNavigationProvider } = createSimpleContext({
  name: "AppNavigation",
  gate: false,
  init: () => {
    const navigate = useNavigate()
    const location = useLocation()
    const collapse = useSidebarCollapse()
    const openSettings = useSettingsCommand()
    const settings = useSettingsSurface()
    const layout = useLayout()
    const global = useGlobal()
    const servers = useServers()
    const sectionOf = () => sidebarSectionForPath(location.pathname, settings.active() ? settings.view().tab : undefined)
    const [section, setSection] = createSignal<SidebarSection>(sectionOf())

    createEffect(() => setSection(sectionOf()))

    // Projects opens the focused server's last selected project, else its first, so the icon leads to a
    // screen rather than repeating Home. Without a project the landing screen already lists them.
    const openProjects = async () => {
      const selection = layout.home.selection()
      const connection =
        servers.visible.find((item) => ServerConnection.key(item) === selection.server) ?? servers.visible[0]

      if (!connection) return navigate("/")
      const projects = await global
        .ensureServerCtx(connection)
        .sdk.api.project.projectV2.list()
        .catch(() => [])
      const project =
        projects.find(
          (item) =>
            (!!selection.directory && item.defaultRoot === selection.directory) ||
            (!!selection.directory && item.roots.includes(selection.directory)),
        ) ?? projects[0]

      if (!project) return navigate("/")
      navigate(projectHref(ServerConnection.key(connection), project.id))
    }

    const select = (next: SidebarSection) => {
      // The icon for the screen already on show must not push a duplicate history entry.
      if (next === sectionOf()) return
      collapse.set(false)
      setSection(next)
      if (next === "settings") return openSettings()
      // Extensions is a Settings surface; the rail addresses its tab directly.
      if (next === "extensions") return navigate(settingsViewUrl({ type: "root", tab: "extensions" }))
      if (next === "tasks" || next === "scheduler" || next === "knowledge") {
        const server = taskCenterServerKey({
          route: layout.route(),
          selection: layout.home.selection().server,
          visible: servers.visible.map(ServerConnection.key),
        })

        if (!server) return
        if (next === "tasks") return navigate(tasksHref(server))
        navigate(next === "scheduler" ? schedulerHref(server) : knowledgeHref(server))
        return
      }
      if (next === "projects") return void openProjects()
      navigate("/")
    }

    const profileActive = () => {
      const view = settings.view()
      return settings.active() && view.type === "root" && view.tab === "profile"
    }

    const openProfile = () => {
      if (profileActive()) return
      collapse.set(false)
      setSection("settings")
      navigate(settingsViewUrl({ type: "root", tab: "profile" }))
    }

    return { section, select, profileActive, openProfile }
  },
})

/** The shell's rail, bound to the shared selection. Every main screen renders this same component. */
export function AppNavigationRail() {
  const navigation = useAppNavigation()
  const collapse = useSidebarCollapse()

  return (
    <NavigationRail
      active={navigation.section()}
      profileActive={navigation.profileActive()}
      collapsed={collapse.collapsed()}
      onSelect={navigation.select}
      onProfile={navigation.openProfile}
      onExpand={() => collapse.set(false)}
    />
  )
}
