import { type ComponentProps, splitProps } from "solid-js"

export interface SettingsBadgeProps extends ComponentProps<"span"> {
  variant?: "default" | "success" | "warning" | "error" | "info" | "outline"
  size?: "sm" | "md"
}

export function SettingsBadge(props: SettingsBadgeProps) {
  const [local, rest] = splitProps(props, ["variant", "size", "class", "children"])

  const variantClass = () => {
    switch (local.variant) {
      case "success":
        return "bg-settings-accent-emerald/15 text-settings-accent-emerald border-settings-accent-emerald/30"
      case "warning":
        return "bg-amber-500/15 text-amber-400 border-amber-500/30"
      case "error":
        return "bg-settings-state-error-bg text-settings-state-error border-settings-state-error/30"
      case "info":
        return "bg-settings-accent-blue/15 text-settings-accent-blue border-settings-accent-blue/30"
      case "outline":
        return "bg-transparent text-settings-text-secondary border-settings-border-subtle"
      case "default":
      default:
        return "bg-settings-surface-elevated text-settings-text-secondary border-settings-border-subtle"
    }
  }

  const sizeClass = () => {
    switch (local.size) {
      case "sm":
        return "px-1.5 py-0.2 text-[10px] tracking-wider uppercase font-mono"
      case "md":
      default:
        return "px-2 py-0.5 text-xs font-medium"
    }
  }

  return (
    <span
      data-component="settings-badge"
      class={`inline-flex items-center gap-1 rounded-full border ${variantClass()} ${sizeClass()} ${local.class ?? ""}`}
      {...rest}
    >
      {local.children}
    </span>
  )
}
