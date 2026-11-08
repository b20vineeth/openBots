import { Button } from "@openbots/ui/button"
import { Icon } from "@openbots/ui/icon"
import { Menu } from "@openbots/ui/menu"
import { Tabs } from "@openbots/ui/tabs"
import { createEffect, ErrorBoundary, For, on, Show, type Accessor, type ComponentProps, type JSX } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useSettingsServers } from "./servers/inventory"
import { LucideIcon, type LucideIconName, type IconColorTint } from "./icons"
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
  action?: JSX.Element
  items: readonly SettingsNavItem[]
}

const navIconMap: Record<string, { icon: LucideIconName; tint: IconColorTint }> = {
  profile: { icon: "user", tint: "purple" },
  general: { icon: "sliders-horizontal", tint: "purple" },
  appearance: { icon: "palette", tint: "orange" },
  browser: { icon: "globe", tint: "blue" },
  notifications: { icon: "bell", tint: "blue" },
  shortcuts: { icon: "keyboard", tint: "teal" },
  projects: { icon: "folder", tint: "amber" },
  providers: { icon: "cpu", tint: "purple" },
  models: { icon: "sparkles", tint: "gold" },
  "extensions:mcps": { icon: "plug", tint: "blue" },
  "extensions:plugins": { icon: "blocks", tint: "violet" },
  "extensions:skills": { icon: "book-open", tint: "teal" },
  servers: { icon: "cpu", tint: "purple" },
}

function NavItemIcon(props: { value: string; fallbackIcon: ComponentProps<typeof Icon>["name"] }) {
  const mapped = () => navIconMap[props.value]
  return (
    <Show
      when={mapped()}
      fallback={<Icon name={props.fallbackIcon} class="shrink-0" />}
    >
      {(info) => (
        <span
          data-slot={`nav-icon--${info().tint}`}
          class="shrink-0 inline-flex items-center justify-center w-[18px] h-[18px]"
        >
          <LucideIcon name={info().icon} size={16} />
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
  backLabel: string
  onBack: () => void
  onChange: (value: string) => void
  /** True while the settings catalogs this page depends on are still loading. */
  loading?: Accessor<boolean>
  mobileAction?: JSX.Element
  children: JSX.Element
}) {
  const surface = useSettingsSurface()
  const searchable = () => surface.view().type === "root"
  const language = useLanguage()
  const platform = usePlatform()
  const servers = useSettingsServers()
  const delayedLoading = createDelayedLoading(() => props.loading?.() ?? false)

  // Real connection status: at least one server connection is alive
  const isEngineConnected = () => {
    const list = servers()
    return list.some((s) => !!s.connection && s.source?.entry.state !== "starting")
  }

  const back = () => {
    if (!searchable() && surface.search.back()) return
    props.onBack()
  }

  const backLabel = () =>
    !searchable() && surface.search.state.selected ? language.t("settings.backToSettings") : props.backLabel

  const selected = () => props.selected ?? props.value

  const current = () => props.groups.flatMap((group) => group.items).find((item) => item.value === selected())

  const change = (value: string) => {
    surface.search.clear()
    props.onChange(value)
  }

  return (
    <Tabs orientation="vertical" variant="settings" value={props.value} onChange={change} class="settings">
      <div class="settings-mobile-nav">
        <Button type="button" variant="ghost" class="settings-back" onClick={back} aria-label={backLabel()}>
          <Icon name="arrow-left" size="small" class="settings-back-icon" />
          <span>{backLabel()}</span>
        </Button>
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
          <Button type="button" variant="ghost" class="settings-back" onClick={back} aria-label={backLabel()}>
            <Icon name="arrow-left" size="small" class="settings-back-icon" />
            <span>{backLabel()}</span>
          </Button>
          <Tabs.List class="settings-nav-groups">
              <For each={props.groups}>
                {(group) => (
                  <div class="settings-nav-group">
                    <Show when={group.label || group.action}>
                      <div class="settings-nav-group-header" data-component="settings-nav-group-header">
                        <span>{group.label}</span>
                        {group.action}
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
          <div class="settings-sidebar-engine-card mt-auto p-2.5 rounded-lg flex items-center justify-between border border-[var(--settings-border-subtle)] bg-[var(--settings-surface-control)]">
            <div class="flex items-center gap-2">
              <div
                class={`w-2 h-2 rounded-full ${
                  isEngineConnected()
                    ? "bg-[var(--settings-accent-emerald)] animate-pulse"
                    : "bg-[var(--settings-text-muted)] opacity-60"
                }`}
              />
              <div class="flex flex-col">
                <span class="text-[11px] font-semibold text-[var(--settings-text-primary)] leading-tight">
                  Local Engine
                </span>
                <span class="text-[10px] text-[var(--settings-text-muted)] font-mono leading-tight">
                  {platform.version ? `v${platform.version}-desktop` : "v2.14.0-desktop"}
                </span>
              </div>
            </div>
            <Show
              when={isEngineConnected()}
              fallback={
                <span class="text-[10px] text-[var(--settings-text-muted)] font-mono">
                  idle
                </span>
              }
            >
              <span class="text-[var(--settings-accent-emerald)] flex items-center">
                <Icon name="check-small" size="small" />
              </span>
            </Show>
          </div>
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
