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
      class={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-settings-border-focus focus-visible:ring-offset-2 focus-visible:ring-offset-settings-canvas-base disabled:cursor-not-allowed disabled:opacity-50 ${
        local.checked ? "bg-settings-accent-primary" : "bg-settings-surface-elevated"
      } ${local.class ?? ""}`}
      {...rest}
    >
      <span
        aria-hidden="true"
        class={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out mt-0.5 ${
          local.checked ? "translate-x-5.5" : "translate-x-0.5"
        }`}
      />
    </button>
  )
}
