import { splitProps, type ComponentProps } from "solid-js"

export interface SurfaceProps extends ComponentProps<"div"> {
  variant?: "canvas" | "card" | "elevated" | "highest" | "control" | "sidebar"
  elevation?: "none" | "low" | "medium" | "high"
  border?: boolean
}

export function Surface(props: SurfaceProps) {
  const [local, rest] = splitProps(props, [
    "variant",
    "elevation",
    "border",
    "class",
    "classList",
    "children",
  ])

  const bgClass = () => {
    switch (local.variant) {
      case "canvas":
        return "bg-[var(--ob-canvas,#faf8ff)] text-[var(--ob-text-primary,#131b2e)]"
      case "sidebar":
        return "bg-[var(--ob-canvas-sidebar,#f5f7fc)] text-[var(--ob-text-primary,#131b2e)]"
      case "elevated":
        return "bg-[var(--ob-surface-elevated,#ffffff)] text-[var(--ob-text-primary,#131b2e)]"
      case "highest":
        return "bg-[var(--ob-surface-highest,#e5eeff)] text-[var(--ob-text-primary,#131b2e)]"
      case "control":
        return "bg-[var(--ob-surface-control,#ffffff)] text-[var(--ob-text-primary,#131b2e)]"
      case "card":
      default:
        return "bg-[var(--ob-surface-card,#ffffff)] text-[var(--ob-text-primary,#131b2e)]"
    }
  }

  const elevationClass = () => {
    switch (local.elevation) {
      case "low":
        return "shadow-[var(--ob-shadow-control)]"
      case "medium":
        return "shadow-[var(--ob-shadow-card)]"
      case "high":
        return "shadow-[var(--ob-shadow-card-hover)]"
      case "none":
      default:
        return ""
    }
  }

  return (
    <div
      data-component="surface"
      data-variant={local.variant ?? "card"}
      class={`${bgClass()} ${elevationClass()} ${
        local.border !== false ? "border border-[var(--ob-border-subtle,#e2e6f0)]" : ""
      } rounded-[var(--ob-radius-lg,12px)] transition-colors font-sans ${local.class ?? ""}`}
      classList={local.classList}
      {...rest}
    >
      {local.children}
    </div>
  )
}
