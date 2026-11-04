import { Button } from "@openbots/ui/button"
import { type ComponentProps, splitProps } from "solid-js"

export interface SettingsButtonProps extends ComponentProps<"button"> {
  variant?: "primary" | "secondary" | "danger" | "ghost"
  size?: "sm" | "md" | "lg"
  loading?: boolean
}

const variant = {
  primary: "primary",
  secondary: "secondary",
  danger: "danger",
  ghost: "ghost",
} as const

const size = { sm: "small", md: "normal", lg: "large" } as const

export function SettingsButton(props: SettingsButtonProps) {
  const [local, rest] = splitProps(props, ["variant", "size", "loading"])

  return (
    <Button
      {...rest}
      variant={variant[local.variant ?? "secondary"]}
      size={size[local.size ?? "md"]}
      loading={local.loading}
    />
  )
}

export interface SettingsIconButtonProps extends ComponentProps<"button"> {
  label: string
  variant?: "primary" | "secondary" | "danger" | "ghost"
  size?: "sm" | "md" | "lg"
}

export function SettingsIconButton(props: SettingsIconButtonProps) {
  const [local, rest] = splitProps(props, ["label", "variant", "size", "class", "children", "disabled"])

  const variantClass = () => {
    switch (local.variant) {
      case "primary":
        return "bg-settings-accent-primary text-settings-canvas-base hover:opacity-90 active:scale-[0.98]"
      case "danger":
        return "bg-settings-state-error-bg text-settings-state-error hover:bg-opacity-80 border border-settings-state-error/30"
      case "secondary":
        return "bg-settings-surface-card hover:bg-settings-surface-card-hover text-settings-text-primary border border-settings-border-subtle"
      case "ghost":
      default:
        return "bg-transparent text-settings-text-muted hover:text-settings-text-primary hover:bg-settings-surface-card-hover"
    }
  }

  const sizeClass = () => {
    switch (local.size) {
      case "sm":
        return "w-6 h-6 rounded-md p-1"
      case "lg":
        return "w-9 h-9 rounded-lg p-2"
      case "md":
      default:
        return "w-7 h-7 rounded-lg p-1.5"
    }
  }

  return (
    <button
      data-component="settings-icon-button"
      type="button"
      aria-label={local.label}
      title={local.label}
      disabled={local.disabled}
      class={`inline-flex items-center justify-center transition-all duration-150 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-settings-border-focus ${variantClass()} ${sizeClass()} ${local.class ?? ""}`}
      {...rest}
    >
      {local.children}
    </button>
  )
}
