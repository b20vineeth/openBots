import { splitProps, type ComponentProps } from "solid-js"

export interface ToolbarProps extends ComponentProps<"div"> {
  orientation?: "horizontal" | "vertical"
}

export function Toolbar(props: ToolbarProps) {
  const [local, rest] = splitProps(props, [
    "orientation",
    "class",
    "classList",
    "children",
  ])

  return (
    <div
      role="toolbar"
      data-component="toolbar"
      aria-orientation={local.orientation ?? "horizontal"}
      class={`inline-flex items-center gap-1 p-1 rounded-[var(--ob-radius-md,8px)] border border-[var(--ob-border-subtle,#e2e6f0)] bg-[var(--ob-surface-card,#ffffff)] shadow-[var(--ob-shadow-control)] text-xs font-sans ${
        local.orientation === "vertical" ? "flex-col" : "flex-row"
      } ${local.class ?? ""}`}
      classList={local.classList}
      {...rest}
    >
      {local.children}
    </div>
  )
}
