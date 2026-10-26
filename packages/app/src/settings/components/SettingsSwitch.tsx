import { type ComponentProps, splitProps } from "solid-js"

export interface SettingsSwitchProps extends Omit<ComponentProps<"button">, "onChange"> {
  checked: boolean
  onChange?: (checked: boolean) => void
  label?: string
}

export function SettingsSwitch(props: SettingsSwitchProps) {
  const [local, rest] = splitProps(props, ["checked", "onChange", "label", "disabled", "class"])

  const toggle = () => {
    if (local.disabled) return
    local.onChange?.(!local.checked)
  }

  return (
    <button
      data-component="settings-switch"
      data-checked={local.checked ? "true" : undefined}
      type="button"
      role="switch"
      aria-checked={local.checked}
      aria-label={local.label}
      disabled={local.disabled}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault()
          toggle()
        }
      }}
      style={{
        "background-color": local.checked
          ? "var(--settings-accent-primary)"
          : "var(--settings-surface-highest)",
        border: "1px solid var(--settings-border-subtle)",
      }}
      class={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full p-0.5 transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-settings-border-focus disabled:cursor-not-allowed disabled:opacity-50 ${
        local.class ?? ""
      }`}
      {...rest}
    >
      <span
        data-slot="settings-switch-thumb"
        aria-hidden="true"
        style={{
          "background-color": local.checked ? "#10131c" : "var(--settings-text-primary)",
        }}
        class={`pointer-events-none inline-block h-4.5 w-4.5 transform rounded-full shadow-sm ring-0 transition-transform duration-200 ease-in-out ${
          local.checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  )
}
