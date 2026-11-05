import { Show, splitProps, type JSX } from "solid-js"
import { Button } from "@openbots/ui/button"
import type { GlobalDialogTone } from "@openbots/ui/global-dialog"

export type OpenBotsDialogType = "error" | "warning" | "info" | "success" | "confirm" | "delete"

export interface OpenBotsDialogProps {
  type?: OpenBotsDialogType
  title: string
  description?: string | JSX.Element
  details?: string | JSX.Element
  bannerIcon?: "trash" | "file" | "info" | "warning" | "check" | JSX.Element
  confirmLabel?: string
  cancelLabel?: string
  confirmIcon?: "trash" | "check" | "retry" | JSX.Element
  isLoading?: boolean
  dismissible?: boolean
  onConfirm?: () => void | Promise<void>
  onCancel?: () => void
}

const tone: Record<OpenBotsDialogType, GlobalDialogTone> = {
  error: "danger",
  delete: "danger",
  warning: "warning",
  success: "success",
  info: "brand",
  confirm: "brand",
}

/**
 * Confirmation, warning, error and information popups share the global popup surface. Callers mount
 * this inside the dialog layer or their own overlay, so it renders the panel without a second scrim.
 */
export function OpenBotsDialog(props: OpenBotsDialogProps) {
  const [local] = splitProps(props, [
    "type",
    "title",
    "description",
    "details",
    "confirmLabel",
    "cancelLabel",
    "isLoading",
    "dismissible",
    "onConfirm",
    "onCancel",
  ])

  const type = () => local.type ?? "info"
  const isDismissible = () => local.dismissible !== false
  const isLoading = () => local.isLoading === true

  const cancel = () => {
    if (isLoading()) return
    local.onCancel?.()
  }

  const confirm = () => {
    if (isLoading()) return
    local.onConfirm?.()
  }

  const defaultConfirmLabel = () => {
    switch (type()) {
      case "delete":
        return "Delete"
      case "error":
        return "Retry"
      case "warning":
        return "Continue"
      case "success":
        return "OK"
      case "info":
        return "Got it"
      default:
        return "Confirm"
    }
  }

  const hasCancel = () => type() !== "info" && type() !== "success"

  return (
    <div
      data-slot="global-dialog-panel"
      data-size="small"
      data-variant={type()}
      data-tone={tone[type()]}
      class="openbots-dialog-panel"
    >
      <div data-slot="global-dialog-header">
        <div data-slot="global-dialog-icon" data-tone={tone[type()]}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <Show when={type() === "success"} fallback={<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8" />}>
              <path d="M5 12.5L10 17L19 7.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
            </Show>
            <Show when={type() !== "success" && type() !== "info" && type() !== "confirm"}>
              <path d="M12 7.5V13" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
              <circle cx="12" cy="16.5" r="1" fill="currentColor" />
            </Show>
            <Show when={type() === "info" || type() === "confirm"}>
              <circle cx="12" cy="8" r="1" fill="currentColor" />
              <path d="M12 11.5V17" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
            </Show>
          </svg>
        </div>
        <div data-slot="global-dialog-title-group">
          <h2 data-slot="global-dialog-title" id="openbots-dialog-title">
            {local.title}
          </h2>
          <Show when={local.description}>
            <p data-slot="global-dialog-description" id="openbots-dialog-desc">
              {local.description}
            </p>
          </Show>
        </div>
        <Show when={isDismissible()}>
          <button
            type="button"
            data-slot="global-dialog-close"
            aria-label="Close dialog"
            title="Close dialog"
            disabled={isLoading()}
            onClick={cancel}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M12 4L4 12M4 4L12 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
            </svg>
          </button>
        </Show>
      </div>

      <Show when={local.details}>
        <div data-slot="global-dialog-body">
          <div data-slot="global-dialog-banner">{local.details}</div>
        </div>
      </Show>

      <div data-slot="global-dialog-footer">
        <Show when={hasCancel()}>
          <Button variant="secondary" disabled={isLoading()} onClick={cancel}>
            {local.cancelLabel ?? "Cancel"}
          </Button>
        </Show>
        <Button
          variant={type() === "delete" || type() === "error" ? "danger" : "primary"}
          loading={isLoading()}
          onClick={confirm}
        >
          {local.confirmLabel ?? defaultConfirmLabel()}
        </Button>
      </div>
    </div>
  )
}
