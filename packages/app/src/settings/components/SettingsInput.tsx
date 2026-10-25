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
        return "px-2 py-1 text-xs"
      case "lg":
        return "px-3.5 py-2 text-sm"
      case "md":
      default:
        return "px-3 py-1.5 text-xs"
    }
  }

  return (
    <input
      disabled={local.disabled}
      class={`w-full rounded-lg border bg-settings-surface-card text-settings-text-primary placeholder:text-settings-text-muted shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 ${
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
      class={`w-full rounded-lg border bg-settings-surface-card px-3 py-2 text-xs text-settings-text-primary placeholder:text-settings-text-muted shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 ${
        local.error
          ? "border-settings-state-error focus-visible:ring-settings-state-error"
          : "border-settings-border-subtle focus-visible:ring-settings-border-focus"
      } ${local.class ?? ""}`}
      {...rest}
    />
  )
}
