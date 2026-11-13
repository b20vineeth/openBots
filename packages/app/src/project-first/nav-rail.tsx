import { For, Show, type JSX } from "solid-js"
import { IconButton } from "@openbots/ui/icon-button"
import { Icon } from "@openbots/ui/icon"
import { Tooltip } from "@openbots/ui/tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { LucideIcon, type LucideIconName } from "@/settings/icons"
import { sidebarGroups, sidebarSections, type SidebarSection } from "./nav-model"

export type { SidebarSection } from "./nav-model"
export { sidebarSectionForPath, sidebarSections } from "./nav-model"

const labels: Record<SidebarSection, string> = {
  home: "sidebar.nav.home",
  scheduler: "sidebar.nav.scheduler",
  knowledge: "sidebar.nav.knowledge",
  skills: "sidebar.nav.skills",
  plugins: "sidebar.nav.plugins",
  environment: "sidebar.nav.environment",
  settings: "sidebar.nav.settings",
}

const icons: Record<SidebarSection, LucideIconName> = {
  home: "home",
  scheduler: "calendar-clock",
  knowledge: "book-open",
  skills: "sparkles",
  plugins: "blocks",
  environment: "sliders-horizontal",
  settings: "settings",
}

type RailItem = SidebarSection | "profile"
const railItems: readonly RailItem[] = [...sidebarSections, "profile"]

/**
 * The one navigation rail the application shell renders, on every main screen including Settings.
 * It is purely presentational; the shell binds the route-derived selection to it.
 */
export function NavigationRail(props: {
  active: SidebarSection
  profileActive: boolean
  collapsed: boolean
  onSelect: (section: SidebarSection) => void
  onProfile: () => void
  onExpand: () => void
  onCollapse: () => void
}) {
  const language = useLanguage()
  let buttons: HTMLButtonElement[] = []

  const move = (event: KeyboardEvent, index: number) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return
    event.preventDefault()
    const last = railItems.length - 1
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? last
          : event.key === "ArrowDown"
            ? (index + 1) % railItems.length
            : (index - 1 + railItems.length) % railItems.length
    buttons[next]?.focus()
  }

  const itemButton = (item: RailItem): JSX.Element => {
    const index = railItems.indexOf(item)
    const label = item === "profile" ? language.t("settings.tab.profile") : language.t(labels[item])
    const active = () => (item === "profile" ? props.profileActive : !props.profileActive && props.active === item)

    return (
      <Tooltip placement="right" value={label}>
        <button
          ref={(element) => {
            buttons[index] = element
          }}
          type="button"
          data-nav-section={item}
          data-active={active() ? "" : undefined}
          aria-current={active() ? "page" : undefined}
          aria-label={label}
          class={`flex size-[var(--ob-rail-item-size)] shrink-0 items-center justify-center rounded-[6px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-border-focus)] ${
            active()
              ? "bg-[var(--ob-nav-active)] text-[var(--ob-nav-brand)]"
              : "text-[var(--ob-nav-icon)] hover:bg-[var(--ob-nav-hover)] hover:text-[var(--ob-nav-text)]"
          }`}
          onClick={item === "profile" ? props.onProfile : () => props.onSelect(item)}
          onKeyDown={(event) => move(event, index)}
        >
          <LucideIcon name={item === "profile" ? "user" : icons[item]} size={19} />
        </button>
      </Tooltip>
    )
  }

  return (
    <nav
      data-slot="sidebar-rail"
      aria-label={language.t("sidebar.nav.group")}
      class="flex h-full w-[var(--ob-rail-width)] shrink-0 flex-col items-center overflow-hidden border-r border-[var(--ob-nav-divider)] bg-[var(--ob-sidebar-rail)] py-2"
    >
      <div class="flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto overflow-x-hidden">
        <Show
          when={props.collapsed}
          fallback={
            <Tooltip placement="right" value={language.t("sidebar.collapse")}>
              <IconButton
                variant="ghost-muted"
                size="small"
                icon={<Icon name="sidebar-right" class="rotate-180" />}
                class="shrink-0 text-[var(--ob-nav-icon)]"
                aria-label={language.t("sidebar.collapse")}
                onClick={props.onCollapse}
              />
            </Tooltip>
          }
        >
          <Tooltip placement="right" value={language.t("sidebar.expand")}>
            <IconButton
              variant="ghost-muted"
              size="small"
              icon={<Icon name="sidebar-right" />}
              class="shrink-0 text-[var(--ob-nav-icon)]"
              aria-label={language.t("sidebar.expand")}
              onClick={props.onExpand}
            />
          </Tooltip>
        </Show>
        <For each={sidebarGroups}>
          {(group, index) => (
            <>
              <Show when={index() > 0}>
                <div class="h-px w-6 shrink-0 bg-[var(--ob-nav-divider)]" aria-hidden="true" />
              </Show>
              <div class="flex w-full flex-col items-center gap-2">
                <For each={group}>{(item) => itemButton(item)}</For>
              </div>
            </>
          )}
        </For>
      </div>
      <div class="mt-2 flex w-full shrink-0 flex-col items-center gap-2 pt-1">
        <div class="h-px w-6 shrink-0 bg-[var(--ob-nav-divider)]" aria-hidden="true" />
        {itemButton("profile")}
      </div>
    </nav>
  )
}
