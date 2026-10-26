import { splitProps, type ComponentProps } from "solid-js"
import { Dynamic } from "solid-js/web"

export interface HeadingProps extends ComponentProps<"h1"> {
  level?: 1 | 2 | 3 | 4 | 5 | 6
}

export function Heading(props: HeadingProps) {
  const [local, rest] = splitProps(props, ["level", "class", "classList", "children"])
  const lvl = () => local.level ?? 1

  const sizeClass = () => {
    switch (lvl()) {
      case 1:
        return "text-[18px] font-bold tracking-tight text-[var(--ob-text-primary,#131b2e)]"
      case 2:
        return "text-[16px] font-bold text-[var(--ob-text-primary,#131b2e)]"
      case 3:
        return "text-[14px] font-semibold text-[var(--ob-text-primary,#131b2e)]"
      case 4:
        return "text-[13px] font-semibold text-[var(--ob-text-primary,#131b2e)]"
      case 5:
        return "text-[12px] font-medium text-[var(--ob-text-primary,#131b2e)]"
      case 6:
      default:
        return "text-[11px] font-medium text-[var(--ob-text-secondary,#52617a)]"
    }
  }

  return (
    <Dynamic
      component={`h${lvl()}`}
      data-component="heading"
      data-level={lvl()}
      class={`font-sans leading-tight ${sizeClass()} ${local.class ?? ""}`}
      classList={local.classList}
      {...rest}
    >
      {local.children}
    </Dynamic>
  )
}

export interface TextProps extends ComponentProps<"p"> {
  variant?: "body" | "secondary" | "muted" | "caption" | "small"
  as?: "p" | "span" | "div"
}

export function Text(props: TextProps) {
  const [local, rest] = splitProps(props, [
    "variant",
    "as",
    "class",
    "classList",
    "children",
  ])

  const variantClass = () => {
    switch (local.variant) {
      case "secondary":
        return "text-xs text-[var(--ob-text-secondary,#52617a)] leading-normal"
      case "muted":
        return "text-xs text-[var(--ob-text-muted,#8e9bae)] leading-normal"
      case "caption":
        return "text-[11px] text-[var(--ob-text-muted,#8e9bae)] leading-normal"
      case "small":
        return "text-[10px] text-[var(--ob-text-secondary,#52617a)] leading-tight"
      case "body":
      default:
        return "text-xs text-[var(--ob-text-primary,#131b2e)] leading-relaxed"
    }
  }

  return (
    <Dynamic
      component={local.as ?? "p"}
      data-component="text"
      data-variant={local.variant ?? "body"}
      class={`font-sans ${variantClass()} ${local.class ?? ""}`}
      classList={local.classList}
      {...rest}
    >
      {local.children}
    </Dynamic>
  )
}
