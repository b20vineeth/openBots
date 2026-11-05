import { type ComponentProps, splitProps } from "solid-js"

export interface SettingsTextInputProps extends Omit<ComponentProps<"input">, "size"> {
  error?: boolean
  size?: "sm" | "md" | "lg"
}

export function SettingsTextInput(props: SettingsTextInputProps) {
  const [local, rest] = splitProps(props, ["error", "size", "class", "disabled"])

  const sizeClass = () => {
    switch (local.size) {
      case "sm":
        return "h-7 rounded-md px-2 text-xs"
      case "lg":
        return "h-10 rounded-lg px-3.5 text-sm"
      case "md":
      default:
        return "h-9 rounded-lg px-3 text-[13px]"
    }
  }

  return (
    <input
      disabled={local.disabled}
      class={`w-full border bg-settings-surface-card text-settings-text-primary placeholder:text-settings-text-muted shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 ${
        local.error
          ? "border-settings-state-error focus-visible:ring-settings-state-error"
          : "border-settings-border-subtle focus-visible:ring-settings-border-focus hover:border-settings-border-subtle"
      } ${sizeClass()} ${local.class ?? ""}`}
      {...rest}
    />
  )
}

export interface SettingsTextareaProps extends ComponentProps<"textarea"> {
  error?: boolean
}

export function SettingsTextarea(props: SettingsTextareaProps) {
  const [local, rest] = splitProps(props, ["error", "class", "disabled"])

  return (
    <textarea
      disabled={local.disabled}
      class={`min-h-24 w-full rounded-lg border bg-settings-surface-card px-3 py-2 text-[13px] leading-5 text-settings-text-primary placeholder:text-settings-text-muted shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 ${
        local.error
          ? "border-settings-state-error focus-visible:ring-settings-state-error"
          : "border-settings-border-subtle focus-visible:ring-settings-border-focus"
      } ${local.class ?? ""}`}
      {...rest}
    />
  )
}
