import { For, type JSX } from "solid-js"

export interface SettingsTabItem<T = string> {
  id: T
  label: string | JSX.Element
  icon?: JSX.Element
  count?: number
}

export interface SettingsTabsProps<T = string> {
  tabs: readonly SettingsTabItem<T>[]
  active: T
  onChange: (id: T) => void
  class?: string
}

export function SettingsTabs<T = string>(props: SettingsTabsProps<T>) {
  return (
    <div
      role="tablist"
      class={`flex items-center gap-1 border-b border-settings-border-subtle ${props.class ?? ""}`}
    >
      <For each={props.tabs}>
        {(tab) => {
          const isActive = () => tab.id === props.active

          return (
            <button
              type="button"
              role="tab"
              aria-selected={isActive()}
              onClick={() => props.onChange(tab.id)}
              class={`flex items-center gap-2 px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-settings-border-focus ${
                isActive()
                  ? "border-settings-accent-primary text-settings-text-primary"
                  : "border-transparent text-settings-text-muted hover:text-settings-text-secondary hover:border-settings-border-subtle"
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.count !== undefined ? (
                <span class="rounded-full bg-settings-surface-elevated px-1.5 py-0.2 text-[10px] text-settings-text-muted font-mono">
                  {tab.count}
                </span>
              ) : null}
            </button>
          )
        }}
      </For>
    </div>
  )
}
