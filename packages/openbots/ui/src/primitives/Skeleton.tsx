import { splitProps, type ComponentProps } from "solid-js"

export interface SkeletonProps extends ComponentProps<"div"> {
  variant?: "text" | "circular" | "rectangular" | "card"
  width?: string | number
  height?: string | number
  animate?: boolean
}

export function Skeleton(props: SkeletonProps) {
  const [local, rest] = splitProps(props, [
    "variant",
    "width",
    "height",
    "animate",
    "class",
    "classList",
    "style",
  ])

  const variantClass = () => {
    switch (local.variant) {
      case "circular":
        return "rounded-full"
      case "card":
        return "rounded-[var(--ob-radius-lg,12px)]"
      case "rectangular":
        return "rounded-[var(--ob-radius-md,8px)]"
      case "text":
      default:
        return "rounded-[var(--ob-radius-sm,4px)] h-3 w-full"
    }
  }

  const computedStyle = () => {
    const styleObj: Record<string, string | number | undefined> =
      typeof local.style === "object" && local.style !== null
        ? { ...local.style }
        : {}
    if (local.width !== undefined) styleObj.width = typeof local.width === "number" ? `${local.width}px` : local.width
    if (local.height !== undefined) styleObj.height = typeof local.height === "number" ? `${local.height}px` : local.height
    return styleObj
  }

  return (
    <div
      data-component="skeleton"
      aria-hidden="true"
      style={computedStyle()}
      class={`bg-[var(--ob-border-subtle,#e2e6f0)] ${
        local.animate !== false ? "animate-pulse" : ""
      } ${variantClass()} ${local.class ?? ""}`}
      classList={local.classList}
      {...rest}
    />
  )
}
