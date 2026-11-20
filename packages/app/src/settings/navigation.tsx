import { Button } from "@openbots/ui/button"
import { Icon } from "@openbots/ui/icon"
import { Menu } from "@openbots/ui/menu"
import { Tabs } from "@openbots/ui/tabs"
import { createEffect, ErrorBoundary, For, on, Show, type Accessor, type ComponentProps, type JSX } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { LucideIcon, type LucideIconName } from "./icons"
import { ErrorPage } from "@/shell/errors/error"
import { useSettingsSurface } from "./surface"
import { GlobalPageLoader } from "@/shell/loading/page-loader"
import { createDelayedLoading } from "@/shell/loading/page-loading"

export type SettingsNavItem = {
  value: string
  label: string
  icon: ComponentProps<typeof Icon>["name"]
  disabled?: boolean
  onPrefetch?: () => void
}

export type SettingsNavGroup = {
  label?: string
  items: readonly SettingsNavItem[]
}

// One icon per page; the colour comes from the item's own state (neutral or the shared active red).
const navIconMap: Record<string, LucideIconName> = {
  profile: "user",
  general: "sliders-horizontal",
  appearance: "palette",
  browser: "globe",
  notifications: "bell",
  shortcuts: "keyboard",
  projects: "folder",
  providers: "cpu",
  models: "sparkles",
  "extensions:mcps": "plug",
  "extensions:plugins": "blocks",
  "extensions:skills": "book-open",
  servers: "cpu",
}

function NavItemIcon(props: { value: string; fallbackIcon: ComponentProps<typeof Icon>["name"] }) {
  const mapped = () => navIconMap[props.value]
  return (
    <Show
      when={mapped()}
      fallback={<Icon name={props.fallbackIcon} class="shrink-0" />}
    >
      {(icon) => (
        <span data-slot="nav-icon" class="inline-flex size-[16px] shrink-0 items-center justify-center">
          <LucideIcon name={icon()} size={16} />
        </span>
      )}
    </Show>
  )
}

export function SettingsNavigation(props: {
  /** The rendered page. It must match a `Tabs.Content` value. */
  value: string
  /** The sidebar item to highlight when it differs from the rendered page, such as `extensions:mcps`. */
  selected?: string
  groups: readonly SettingsNavGroup[]
  /** A page reached from the main chat surface has no back control: the application rail returns there. */
  backLabel?: string
  onBack?: () => void
  onChange: (value: string) => void
  /** True while the settings catalogs this page depends on are still loading. */
  loading?: Accessor<boolean>
  mobileAction?: JSX.Element
  children: JSX.Element
}) {
  const surface = useSettingsSurface()
  const searchable = () => surface.view().type === "root"
  const language = useLanguage()
  const delayedLoading = createDelayedLoading(() => props.loading?.() ?? false)

  const hasBack = () => props.onBack !== undefined

  const back = () => {
    if (!searchable() && surface.search.back()) return
    props.onBack?.()
  }

  const backLabel = () =>
    !searchable() && surface.search.state.selected
      ? language.t("settings.backToSettings")
      : (props.backLabel ?? "")

  const selected = () => props.selected ?? props.value

  const current = () => props.groups.flatMap((group) => group.items).find((item) => item.value === selected())

  const change = (value: string) => {
    surface.search.clear()
    props.onChange(value)
  }

  return (
    <Tabs orientation="vertical" variant="settings" value={props.value} onChange={change} class="settings">
      <div class="settings-mobile-nav" data-back={hasBack() ? undefined : "false"}>
        <Show when={hasBack()}>
          <Button type="button" variant="ghost" class="settings-back" onClick={back} aria-label={backLabel()}>
            <Icon name="arrow-left" size="small" class="settings-back-icon" />
            <span>{backLabel()}</span>
          </Button>
        </Show>
        <div class="settings-mobile-actions">
          {props.mobileAction}
          <Menu placement="bottom-end" gutter={8}>
            <Menu.Trigger as={Button} size="normal" variant="outline" class="settings-mobile-menu-trigger">
              <span>{current()?.label}</span>
              <Icon name="chevron-down" size="small" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content class="settings-mobile-menu" onEscapeKeyDown={(event) => event.stopPropagation()}>
                <Menu.RadioGroup value={selected()} onChange={change}>
                  <For each={props.groups}>
                    {(group, index) => (
                      <>
                        <Show when={index() > 0}>
                          <Menu.Separator />
                        </Show>
                        <For each={group.items}>
                          {(item) => (
                            <Menu.RadioItem
                              value={item.value}
                              disabled={item.disabled}
                              closeOnSelect
                              onPointerEnter={(event: PointerEvent) => {
                                if (item.disabled || event.pointerType === "touch") return
                                item.onPrefetch?.()
                              }}
                              onFocus={() => !item.disabled && item.onPrefetch?.()}
                            >
                              <NavItemIcon value={item.value} fallbackIcon={item.icon} />
                              {item.label}
                            </Menu.RadioItem>
                          )}
                        </For>
                      </>
                    )}
                  </For>
                </Menu.RadioGroup>
              </Menu.Content>
            </Menu.Portal>
          </Menu>
        </div>
      </div>
      <aside class="settings-sidebar" data-searchable={searchable()}>
        <div class="settings-nav">
          <Show when={hasBack()}>
            <Button type="button" variant="ghost" class="settings-back" onClick={back} aria-label={backLabel()}>
              <Icon name="arrow-left" size="small" class="settings-back-icon" />
              <span>{backLabel()}</span>
            </Button>
          </Show>
          <Tabs.List class="settings-nav-groups">
              <For each={props.groups}>
                {(group) => (
                  <div class="settings-nav-group">
                    <Show when={group.label}>
                      <div class="settings-nav-group-header" data-component="settings-nav-group-header">
                        <span>{group.label}</span>
                      </div>
                    </Show>
                    <For each={group.items}>
                      {(item) => (
                        <Tabs.Trigger
                          value={item.value}
                          disabled={item.disabled}
                          // The parent page value cannot name every extension subtab item, so the highlight
                          // follows `selected` instead of the collection's own selection state.
                          data-selected={item.value === selected() ? "" : undefined}
                          aria-selected={item.value === selected()}
                          onPointerEnter={(event: PointerEvent) => {
                            if (item.disabled || event.pointerType === "touch") return
                            item.onPrefetch?.()
                          }}
                          onFocus={() => !item.disabled && item.onPrefetch?.()}
                        >
                          <NavItemIcon value={item.value} fallbackIcon={item.icon} />
                          {item.label}
                        </Tabs.Trigger>
                      )}
                    </For>
                  </div>
                )}
              </For>
            </Tabs.List>
        </div>
      </aside>
      <div class="settings-content">
        {/* The navigation stays interactive while the settings catalogs load. */}
        <Show when={!delayedLoading()} fallback={<GlobalPageLoader />}>
          <ErrorBoundary
            fallback={(error, reset) => {
              // Keep a failed page inside the content area; choosing another page renders it again.
              createEffect(on(() => props.value, reset, { defer: true }))

              return <ErrorPage error={error} />
            }}
          >
            {props.children}
          </ErrorBoundary>
        </Show>
      </div>
    </Tabs>
  )
}
