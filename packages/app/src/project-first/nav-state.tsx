import { useLocation, useNavigate } from "@solidjs/router"
import { createEffect, createSignal } from "solid-js"
import { createSimpleContext } from "@openbots/ui/context"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import { useSettingsCommand } from "@/settings/command"
import { settingsViewUrl } from "@/settings/route"
import { useSettingsSurface } from "@/settings/surface"
import { useSidebarCollapse } from "./collapse-context"
import { NavigationRail } from "./nav-rail"
import { sidebarSectionForPath, unavailableSections, type SidebarSection } from "./nav-model"

const unavailableNames = {
  agents: "sidebar.nav.agents",
  scheduler: "sidebar.nav.scheduler",
  environments: "sidebar.nav.environments",
} as const

/**
 * Route-derived navigation shared by the shell's rail.
 *
 * The rail belongs to the shell rather than to any one sidebar, so the selection has exactly one owner:
 * Settings is a surface over whatever screen opened it and always wins.
 */
export const { use: useAppNavigation, provider: AppNavigationProvider } = createSimpleContext({
  name: "AppNavigation",
  gate: false,
  init: () => {
    const navigate = useNavigate()
    const location = useLocation()
    const language = useLanguage()
    const collapse = useSidebarCollapse()
    const openSettings = useSettingsCommand()
    const settings = useSettingsSurface()
    const [section, setSection] = createSignal<SidebarSection>(
      sidebarSectionForPath(location.pathname, settings.active()),
    )

    createEffect(() => setSection(sidebarSectionForPath(location.pathname, settings.active())))

    const select = (next: SidebarSection) => {
      if (unavailableSections.has(next)) {
        showToast(
          language.t("sidebar.nav.unavailable", {
            name: language.t(unavailableNames[next as keyof typeof unavailableNames]),
          }),
        )
        return
      }
      collapse.set(false)
      setSection(next)
      if (next === "settings") return openSettings()
      // Skills and Plugins are Settings surfaces in this build, opened at their own subtab.
      if (next === "skills" || next === "plugins")
        return navigate(settingsViewUrl({ type: "root", tab: "extensions", subtab: next }))
      navigate("/")
    }

    const profileActive = () => {
      const view = settings.view()
      return settings.active() && view.type === "root" && view.tab === "profile"
    }

    const openProfile = () => {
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
