import { For, Show } from "solid-js"
import { IconButton } from "@openbots/ui/icon-button"
import { Icon } from "@openbots/ui/icon"
import { Tooltip } from "@openbots/ui/tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { LucideIcon, type LucideIconName } from "@/settings/icons"
import { sidebarSections, unavailableSections, type SidebarSection } from "./nav-model"

export type { SidebarSection } from "./nav-model"
export { sidebarSectionForPath, sidebarSections, unavailableSections } from "./nav-model"

const labels: Record<SidebarSection, string> = {
  home: "sidebar.nav.home",
  projects: "sidebar.nav.projects",
  history: "sidebar.nav.history",
  agents: "sidebar.nav.agents",
  skills: "sidebar.nav.skills",
  scheduler: "sidebar.nav.scheduler",
  plugins: "sidebar.nav.plugins",
  environments: "sidebar.nav.environments",
  settings: "sidebar.nav.settings",
}

const icons: Record<SidebarSection, LucideIconName> = {
  home: "home",
  projects: "folder",
  history: "history",
  agents: "bot",
  skills: "book-open",
  scheduler: "calendar",
  plugins: "plug",
  environments: "box",
  settings: "settings",
}

export function NavigationRail(props: {
  active: SidebarSection
  collapsed: boolean
  topInset?: number
  onSelect: (section: SidebarSection) => void
  onExpand: () => void
}) {
  const language = useLanguage()
  let buttons: HTMLButtonElement[] = []

  const move = (event: KeyboardEvent, index: number) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return
    event.preventDefault()
    const last = sidebarSections.length - 1
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? last
          : event.key === "ArrowDown"
            ? (index + 1) % sidebarSections.length
            : (index - 1 + sidebarSections.length) % sidebarSections.length
    buttons[next]?.focus()
  }

  return (
    <nav
      data-slot="sidebar-rail"
      aria-label={language.t("sidebar.nav.group")}
      class="flex h-full w-[52px] shrink-0 flex-col items-center gap-1.5 overflow-y-auto bg-[var(--ob-sidebar-rail)] py-3"
      style={props.topInset === undefined ? undefined : { "padding-top": `${props.topInset}px` }}
    >
      <Show when={props.collapsed}>
        <Tooltip placement="right" value={language.t("sidebar.expand")}>
          <IconButton
            variant="ghost-muted"
            size="small"
            icon={<Icon name="sidebar-right" />}
            class="mb-1 shrink-0 text-[var(--ob-nav-icon)]"
            aria-label={language.t("sidebar.expand")}
            onClick={props.onExpand}
          />
        </Tooltip>
      </Show>
      <For each={sidebarSections}>
        {(item, index) => (
          <>
            <Show when={item === "settings"}>
              <div class="my-1 h-px w-6 shrink-0 bg-[var(--ob-nav-divider)]" aria-hidden="true" />
            </Show>
            <Tooltip
              placement="right"
              value={
                unavailableSections.has(item)
                  ? language.t("sidebar.nav.unavailable", { name: language.t(labels[item]) })
                  : language.t(labels[item])
              }
            >
              <button
                ref={(element) => {
                  buttons[index()] = element
                }}
                type="button"
                data-nav-section={item}
                data-active={props.active === item ? "" : undefined}
                data-unavailable={unavailableSections.has(item) ? "" : undefined}
                aria-current={props.active === item ? "page" : undefined}
                aria-label={language.t(labels[item])}
                class={`flex size-10 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-border-focus)] ${
                  props.active === item
                    ? "bg-[var(--ob-nav-active)] text-[var(--ob-nav-active-text)]"
                    : "text-[var(--ob-nav-icon)] hover:bg-[var(--ob-nav-hover)] hover:text-[var(--ob-nav-text)]"
                } ${unavailableSections.has(item) ? "opacity-55" : ""}`}
                onClick={() => props.onSelect(item)}
                onKeyDown={(event) => move(event, index())}
              >
                <LucideIcon name={icons[item]} size={20} />
              </button>
            </Tooltip>
          </>
        )}
      </For>
    </nav>
  )
}
