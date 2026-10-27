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
      class={`settings-switch-button ${local.class ?? ""}`}
      {...rest}
    >
      <span
        data-slot="settings-switch-thumb"
        aria-hidden="true"
        class="settings-switch-thumb"
      />
    </button>
  )
}
