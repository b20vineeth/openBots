import { Show, type JSX } from "solid-js"
import { GlobalDialog, type GlobalDialogSize } from "@openbots/ui/global-dialog"

export interface SettingsDialogProps {
  open: boolean
  onClose: () => void
  title?: string | JSX.Element
  description?: string | JSX.Element
  icon?: JSX.Element
  children?: JSX.Element
  footer?: JSX.Element
  maxWidth?: "sm" | "md" | "lg" | "xl"
  dismissible?: boolean
  /** Extra hook class for the panel, so one dialog can refine the shared spacing without forking it. */
  class?: string
}

const size: Record<NonNullable<SettingsDialogProps["maxWidth"]>, GlobalDialogSize> = {
  sm: "small",
  md: "medium",
  lg: "large",
  xl: "x-large",
}

/**
 * Settings and module dialogs render through the shared global popup so radius, spacing, buttons,
 * focus handling and keyboard behaviour stay identical to the rest of the application.
 */
export function SettingsDialog(props: SettingsDialogProps) {
  return (
    <GlobalDialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      variant="form"
      size={size[props.maxWidth ?? "md"]}
      title={props.title}
      description={props.description}
      icon={props.icon}
      footer={props.footer}
      dismissible={props.dismissible}
      class={props.class ? `settings-dialog ${props.class}` : "settings-dialog"}
    >
      <Show when={props.children}>{props.children}</Show>
    </GlobalDialog>
  )
}
