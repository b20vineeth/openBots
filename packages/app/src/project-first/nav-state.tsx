import { useLocation, useNavigate } from "@solidjs/router"
import { createEffect, createSignal } from "solid-js"
import { createSimpleContext } from "@openbots/ui/context"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useLayout } from "@/shell/state/layout"
import { knowledgeHref, schedulerHref } from "@/shell/routes/session"
import { useSettingsCommand } from "@/settings/command"
import { settingsViewUrl } from "@/settings/route"
import { useSettingsSurface } from "@/settings/surface"
import { taskCenterServerKey } from "@/task-center/target"
import { useSidebarCollapse } from "./collapse-context"
import { NavigationRail } from "./nav-rail"
import { sidebarSectionForPath, type SidebarSection, type SettingsLocation } from "./nav-model"

/**
 * Route-derived navigation shared by the shell's rail.
 *
 * The rail belongs to the shell rather than to any one sidebar, so the selection has exactly one owner:
 * Settings is a surface over whatever screen opened it, and its entries for Skills, Plugins, and
 * Environments are rail destinations of their own.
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
    const servers = useServers()

    const settingsLocation = (): SettingsLocation | undefined => {
      if (!settings.active()) return
      const view = settings.view()
      return view.subtab ? { tab: view.tab, subtab: view.subtab } : { tab: view.tab }
    }

    const sectionOf = () => sidebarSectionForPath(location.pathname, settingsLocation())
    const [section, setSection] = createSignal<SidebarSection>(sectionOf())

    createEffect(() => setSection(sectionOf()))

    const select = (next: SidebarSection) => {
      // The icon for the screen already on show must not push a duplicate history entry.
      if (next === sectionOf()) return
      collapse.set(false)
      setSection(next)
      if (next === "settings") return openSettings()
      // Skills, Plugins, and Environments are Settings pages with their own rail entry.
      if (next === "skills") return navigate(settingsViewUrl({ type: "root", tab: "extensions", subtab: "skills" }))
      if (next === "plugins") return navigate(settingsViewUrl({ type: "root", tab: "extensions", subtab: "plugins" }))
      if (next === "environment") return navigate(settingsViewUrl({ type: "root", tab: "environments" }))
      if (next === "scheduler" || next === "knowledge") {
        const server = taskCenterServerKey({
          route: layout.route(),
          selection: layout.home.selection().server,
          visible: servers.visible.map(ServerConnection.key),
        })

        if (!server) return
        navigate(next === "scheduler" ? schedulerHref(server) : knowledgeHref(server))
        return
      }
      // Home is the landing screen that lists projects and conversations.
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
      onCollapse={() => collapse.set(true)}
    />
  )
}
