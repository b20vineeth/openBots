import { Root } from "@kobalte/core/button"
import { Show, type ComponentProps, splitProps } from "solid-js"
import { JSX } from "solid-js"
import "./icon-button.css"

export interface IconButtonProps
  extends ComponentProps<typeof Root>,
    Pick<ComponentProps<"button">, "class" | "classList"> {
  icon?: JSX.Element
  size?: "small" | "normal" | "large" | "xlarge"
  variant?: "primary" | "secondary" | "danger" | "neutral" | "contrast" | "submit" | "ghost" | "ghost-muted"
  state?: "rest" | "hover" | "pressed"
  loading?: boolean
}

export function IconButton(props: ComponentProps<"button"> & IconButtonProps) {
  const [local, rest] = splitProps(props, ["variant", "size", "icon", "class", "classList", "state", "loading"])

  return (
    <Root
      {...rest}
      disabled={rest.disabled || local.loading}
      aria-busy={local.loading ? true : rest["aria-busy"]}
      data-component="icon-button-v2"
      data-size={local.size || "normal"}
      data-variant={local.variant || "neutral"}
      data-state={local.state}
      data-loading={local.loading ? "true" : undefined}
      classList={{
        ...local.classList,
        [local.class ?? ""]: !!local.class,
      }}
    >
      <Show when={local.loading} fallback={local.icon}>
        <span class="ob-icon-button__spinner" data-slot="icon-button-spinner" aria-hidden="true" />
      </Show>
    </Root>
  )
}
