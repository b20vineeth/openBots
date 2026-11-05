import { Button } from "@openbots/ui/button"
import { IconButton } from "@openbots/ui/icon-button"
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
  loading?: boolean
}

const iconVariant = {
  primary: "primary",
  secondary: "secondary",
  danger: "danger",
  ghost: "ghost",
} as const

const iconSize = { sm: "small", md: "normal", lg: "large" } as const

export function SettingsIconButton(props: SettingsIconButtonProps) {
  const [local, rest] = splitProps(props, ["label", "variant", "size", "loading", "children"])

  return (
    <IconButton
      {...rest}
      aria-label={local.label}
      title={local.label}
      variant={iconVariant[local.variant ?? "ghost"]}
      size={iconSize[local.size ?? "md"]}
      loading={local.loading}
      icon={local.children}
    />
  )
}
