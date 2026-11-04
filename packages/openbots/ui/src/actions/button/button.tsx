import { Root } from "@kobalte/core/button"
import { type ComponentProps, Show, splitProps } from "solid-js"
import { Icon, type IconProps } from "@openbots/ui/icon"
import "./button.css"

export interface ButtonProps
  extends ComponentProps<typeof Root>,
    Pick<ComponentProps<"button">, "class" | "classList" | "children"> {
  size?: "small" | "normal" | "large"
  variant?:
    | "primary"
    | "secondary"
    | "neutral"
    | "danger"
    | "warning"
    | "outline"
    | "contrast"
    | "submit"
    | "ghost"
    | "ghost-muted"
    | "ghost-faint"
    | "link"
    | "loading"
  icon?: IconProps["name"]
  /** Keeps the label visible, disables the button, and marks it busy while an async action runs. */
  loading?: boolean
}

const sizeClass = { small: "sm", normal: "md", large: "lg" } as const

export function Button(props: ButtonProps) {
  const [split, rest] = splitProps(props, [
    "variant",
    "size",
    "icon",
    "class",
    "classList",
    "loading",
    "children",
  ])

  const variant = () => split.variant ?? "neutral"
  const size = () => split.size ?? "normal"

  return (
    <Root
      {...rest}
      disabled={rest.disabled || split.loading}
      aria-busy={split.loading ? true : rest["aria-busy"]}
      data-component="button-v2"
      data-size={size()}
      data-variant={variant()}
      data-icon={split.icon}
      data-loading={split.loading ? "true" : undefined}
      classList={{
        "ob-button": true,
        [`ob-button--${variant()}`]: true,
        [`ob-button--${sizeClass[size()]}`]: true,
        "ob-button--loading": !!split.loading,
        ...split.classList,
        [split.class ?? ""]: !!split.class,
      }}
    >
      <Show when={split.loading}>
        <span class="ob-button__spinner" data-slot="button-spinner" aria-hidden="true" />
      </Show>
      <Show when={split.icon}>{(icon) => <Icon name={icon()} />}</Show>
      {split.children}
    </Root>
  )
}
