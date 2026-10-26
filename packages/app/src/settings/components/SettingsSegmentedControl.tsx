import { For, type JSX } from "solid-js"

export interface SettingsSegmentedItem<T = string> {
  value: T
  label: string | JSX.Element
  icon?: JSX.Element
  disabled?: boolean
}

export interface SettingsSegmentedControlProps<T = string> {
  items: readonly SettingsSegmentedItem<T>[]
  value: T
  onChange: (value: T) => void
  disabled?: boolean
  class?: string
}

export function SettingsSegmentedControl<T = string>(props: SettingsSegmentedControlProps<T>) {
  return (
    <div
      data-component="settings-segmented-control"
      role="radiogroup"
      class={`inline-flex items-center rounded-lg border border-settings-border-subtle bg-settings-surface-card p-0.5 text-xs shadow-sm ${
        props.class ?? ""
      }`}
    >
      <For each={props.items}>
        {(item) => {
          const isSelected = () => item.value === props.value
          const isDisabled = () => props.disabled || item.disabled

          return (
            <button
              data-slot="settings-segmented-control-item"
              data-selected={isSelected() ? "true" : undefined}
              type="button"
              role="radio"
              aria-checked={isSelected()}
              disabled={isDisabled()}
              onClick={() => {
                if (!isDisabled()) props.onChange(item.value)
              }}
              class={`flex items-center justify-center gap-1.5 px-3 py-1 rounded-md font-medium transition-all duration-150 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-settings-border-focus ${
                isSelected()
                  ? "bg-settings-surface-elevated text-settings-text-primary shadow-xs"
                  : "text-settings-text-secondary hover:text-settings-text-primary hover:bg-settings-surface-card-hover"
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          )
        }}
      </For>
    </div>
  )
}
