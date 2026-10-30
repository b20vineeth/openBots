import { Show, splitProps, type JSX } from "solid-js"
import "./openbots-dialog.css"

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

export function OpenBotsDialog(props: OpenBotsDialogProps) {
  const [local] = splitProps(props, [
    "type",
    "title",
    "description",
    "details",
    "bannerIcon",
    "confirmLabel",
    "cancelLabel",
    "confirmIcon",
    "isLoading",
    "dismissible",
    "onConfirm",
    "onCancel",
  ])

  const type = () => local.type ?? "info"
  const isDismissible = () => local.dismissible !== false

  const handleCancel = () => {
    if (local.isLoading) return
    local.onCancel?.()
  }

  const handleConfirm = () => {
    if (local.isLoading) return
    local.onConfirm?.()
  }

  const confirmBtnClass = () => {
    switch (type()) {
      case "error":
      case "delete":
        return "openbots-dialog-btn openbots-dialog-btn-danger"
      case "warning":
        return "openbots-dialog-btn openbots-dialog-btn-warning"
      case "success":
        return "openbots-dialog-btn openbots-dialog-btn-success"
      case "info":
      case "confirm":
      default:
        return "openbots-dialog-btn openbots-dialog-btn-info"
    }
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

  const hasCancel = () => {
    return type() !== "info" && type() !== "success"
  }

  return (
    <div
      class="openbots-dialog-modal"
      data-type={type()}
      role={type() === "delete" || type() === "error" || type() === "warning" ? "alertdialog" : "dialog"}
      aria-modal="true"
      aria-labelledby="openbots-dialog-title"
      aria-describedby="openbots-dialog-desc"
    >
      <div class="openbots-dialog-bg-gradient" />

      {/* Close button */}
      <Show when={isDismissible()}>
        <button
          type="button"
          class="openbots-dialog-close"
          aria-label="Close dialog"
          disabled={local.isLoading}
          onClick={handleCancel}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 4L4 12M4 4L12 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
        </button>
      </Show>

      {/* Colorful Status Icon with Decorative Dots */}
      <div class="openbots-dialog-icon-wrapper">
        <Show when={type() === "error" || type() === "delete"}>
          {/* Red Circle with Exclamation Mark & Bubbles */}
          <svg class="openbots-dialog-particles" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="22" cy="34" r="3.5" fill="#EF233C" opacity="0.35" />
            <circle cx="25" cy="55" r="5" fill="#EF233C" opacity="0.8" />
            <circle cx="30" cy="20" r="2.5" fill="#EF233C" opacity="0.4" />
            <circle cx="78" cy="36" r="3" fill="#EF233C" opacity="0.35" />
            <circle cx="74" cy="58" r="4.5" fill="#EF233C" opacity="0.4" />
            <circle cx="70" cy="22" r="2.5" fill="#EF233C" opacity="0.5" />
          </svg>
          <div class="openbots-dialog-main-icon">
            <svg width="56" height="56" viewBox="0 0 56 56" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="28" cy="28" r="27" fill="#EF233C" />
              <circle cx="28" cy="40.5" r="2.8" fill="white" />
              <path d="M28 15V33" stroke="white" stroke-width="5" stroke-linecap="round" />
            </svg>
          </div>
        </Show>

        <Show when={type() === "warning"}>
          {/* Amber Warning Triangle with Bubbles */}
          <svg class="openbots-dialog-particles" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="20" cy="38" r="3.5" fill="#F59E0B" opacity="0.45" />
            <circle cx="23" cy="58" r="4.5" fill="#F59E0B" opacity="0.8" />
            <circle cx="28" cy="22" r="2.5" fill="#F59E0B" opacity="0.4" />
            <circle cx="77" cy="40" r="3" fill="#F59E0B" opacity="0.4" />
            <circle cx="75" cy="60" r="4" fill="#F59E0B" opacity="0.4" />
            <circle cx="71" cy="24" r="2.5" fill="#F59E0B" opacity="0.5" />
          </svg>
          <div class="openbots-dialog-main-icon">
            <svg width="58" height="58" viewBox="0 0 58 58" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path
                d="M25.4 6.7C27-0.2 31-0.2 32.6 6.7L54.4 44.5C56 47.3 54 51 50.8 51H7.2C4 51 2 47.3 3.6 44.5L25.4 6.7Z"
                fill="#F59E0B"
              />
              <circle cx="29" cy="42" r="2.8" fill="white" />
              <path d="M29 20V34" stroke="white" stroke-width="4.5" stroke-linecap="round" />
            </svg>
          </div>
        </Show>

        <Show when={type() === "info" || type() === "confirm"}>
          {/* Blue Circle with Info Icon & Bubbles */}
          <svg class="openbots-dialog-particles" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="22" cy="34" r="3.5" fill="#2563EB" opacity="0.35" />
            <circle cx="25" cy="55" r="5" fill="#2563EB" opacity="0.8" />
            <circle cx="30" cy="20" r="2.5" fill="#2563EB" opacity="0.4" />
            <circle cx="78" cy="36" r="3" fill="#2563EB" opacity="0.35" />
            <circle cx="74" cy="58" r="4.5" fill="#2563EB" opacity="0.4" />
            <circle cx="70" cy="22" r="2.5" fill="#2563EB" opacity="0.5" />
          </svg>
          <div class="openbots-dialog-main-icon">
            <svg width="56" height="56" viewBox="0 0 56 56" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="28" cy="28" r="27" fill="#2563EB" />
              <circle cx="28" cy="18" r="2.8" fill="white" />
              <path d="M28 25V39" stroke="white" stroke-width="5" stroke-linecap="round" />
            </svg>
          </div>
        </Show>

        <Show when={type() === "success"}>
          {/* Green Circle with White Checkmark & Bubbles */}
          <svg class="openbots-dialog-particles" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="20" cy="38" r="3.5" fill="#16A34A" opacity="0.4" />
            <circle cx="23" cy="58" r="4.5" fill="#16A34A" opacity="0.8" />
            <circle cx="28" cy="22" r="2.5" fill="#16A34A" opacity="0.4" />
            <circle cx="77" cy="40" r="3" fill="#16A34A" opacity="0.4" />
            <circle cx="75" cy="60" r="4" fill="#16A34A" opacity="0.4" />
            <circle cx="71" cy="24" r="2.5" fill="#16A34A" opacity="0.5" />
          </svg>
          <div class="openbots-dialog-main-icon">
            <svg width="56" height="56" viewBox="0 0 56 56" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="28" cy="28" r="27" fill="#16A34A" />
              <path d="M18 28.5L25 35.5L38 21.5" stroke="white" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>
        </Show>
      </div>

      {/* Header */}
      <div class="openbots-dialog-header">
        <h3 id="openbots-dialog-title" class="openbots-dialog-title">
          {local.title}
        </h3>
        <Show when={local.description}>
          <p id="openbots-dialog-desc" class="openbots-dialog-description">
            {local.description}
          </p>
        </Show>
      </div>

      {/* Optional Contextual Information Panel */}
      <Show when={local.details}>
        <div class="openbots-dialog-banner">
          <div class="openbots-dialog-banner-icon">
            <Show
              when={typeof local.bannerIcon === "object"}
              fallback={
                <Show when={type() === "delete" || local.bannerIcon === "trash"}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                </Show>
              }
            >
              {local.bannerIcon}
            </Show>

            <Show when={type() === "warning" && (!local.bannerIcon || local.bannerIcon === "file")}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
            </Show>
          </div>
          <div class="openbots-dialog-banner-content">
            {local.details}
          </div>
        </div>
      </Show>

      {/* Footer / Buttons */}
      <div class="openbots-dialog-footer">
        <Show when={hasCancel()}>
          <button
            type="button"
            class="openbots-dialog-btn openbots-dialog-btn-cancel"
            autofocus={type() === "delete"}
            disabled={local.isLoading}
            onClick={handleCancel}
          >
            {local.cancelLabel ?? "Cancel"}
          </button>
        </Show>

        <button
          type="button"
          class={confirmBtnClass()}
          disabled={local.isLoading}
          onClick={handleConfirm}
        >
          <Show when={local.isLoading}>
            <span class="openbots-dialog-spinner" />
          </Show>
          <Show when={!local.isLoading && (local.confirmIcon === "trash" || type() === "delete")}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            </svg>
          </Show>
          <span>{local.confirmLabel ?? defaultConfirmLabel()}</span>
        </button>
      </div>
    </div>
  )
}
