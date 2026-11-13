import { CloseButton, Content, Description, Overlay, Portal, Root, Title } from "@kobalte/core/dialog"
import { Button } from "@openbots/ui/button"
import { Show, type JSX } from "solid-js"
import { useI18n } from "../../context/i18n"
import "./global-dialog.css"

export type GlobalDialogVariant =
  | "form"
  | "confirmation"
  | "warning"
  | "error"
  | "information"
  | "permission"
  | "connection"

export type GlobalDialogSize = "small" | "medium" | "large" | "x-large"

export type GlobalDialogTone = "brand" | "danger" | "warning" | "success" | "neutral"

export interface GlobalDialogProps {
  open: boolean
  onOpenChange?: (open: boolean) => void
  variant?: GlobalDialogVariant
  size?: GlobalDialogSize
  tone?: GlobalDialogTone
  title?: JSX.Element
  description?: JSX.Element
  icon?: JSX.Element
  dismissible?: boolean
  class?: string
  /** Stable hook for the owning feature's selectors, without displacing the panel's data-slot. */
  dataComponent?: string
  children?: JSX.Element
  footer?: JSX.Element
}

export function GlobalDialogIcon(props: { tone?: GlobalDialogTone; children?: JSX.Element }) {
  return (
    <div data-slot="global-dialog-icon" data-tone={props.tone ?? "brand"}>
      {props.children}
    </div>
  )
}

/**
 * The one popup surface for OpenBots. Kobalte owns the overlay, focus trap, Escape handling, focus
 * restoration and aria wiring, so every caller gets the same behaviour without re-implementing it.
 */
export function GlobalDialog(props: GlobalDialogProps) {
  const i18n = useI18n()
  const dismissible = () => props.dismissible !== false

  const change = (open: boolean) => {
    // A mandatory dialog ignores Escape and backdrop dismissal until its own action closes it.
    if (!open && !dismissible()) return
    props.onOpenChange?.(open)
  }

  return (
    <Root open={props.open} onOpenChange={change}>
      <Portal>
        <Overlay data-slot="global-dialog-overlay" />
        <div data-slot="global-dialog-layer">
          <Content
            data-slot="global-dialog-panel"
            data-component={props.dataComponent}
            data-size={props.size ?? "medium"}
            data-variant={props.variant ?? "form"}
            data-tone={props.tone ?? "brand"}
            class={props.class}
            onKeyDown={(event) => {
              // The dialog owns Escape: closing it must not also dismiss the screen behind it. A control that
              // handles Escape itself, such as an open select, has already prevented the default.
              if (event.key !== "Escape" || event.defaultPrevented) return
              event.stopPropagation()
              change(false)
            }}
            onPointerDownOutside={(event) => {
              if (!dismissible()) event.preventDefault()
            }}
            onOpenAutoFocus={(event) => {
              const autofocus =
                event.currentTarget instanceof HTMLElement
                  ? event.currentTarget.querySelector<HTMLElement>("[autofocus]")
                  : null

              if (!autofocus) return
              event.preventDefault()
              // Kobalte installs its focus trap after this event, so deferring keeps the trap from pulling
              // focus back to the panel after the dialog has chosen its first field.
              setTimeout(() => autofocus.focus({ preventScroll: true }))
            }}
          >
            <div data-slot="global-dialog-header">
              <Show when={props.icon}>{(icon) => <GlobalDialogIcon tone={props.tone}>{icon()}</GlobalDialogIcon>}</Show>
              <div data-slot="global-dialog-title-group">
                <Show when={props.title}>
                  {(title) => <Title data-slot="global-dialog-title">{title()}</Title>}
                </Show>
                <Show when={props.description}>
                  {(description) => <Description data-slot="global-dialog-description">{description()}</Description>}
                </Show>
              </div>
              <Show when={dismissible()}>
                <CloseButton
                  data-slot="global-dialog-close"
                  aria-label={i18n.t("ui.common.close")}
                  title={i18n.t("ui.common.close")}
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M12 4L4 12M4 4L12 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                  </svg>
                </CloseButton>
              </Show>
            </div>

            <Show when={props.children}>
              <div data-slot="global-dialog-body">{props.children}</div>
            </Show>

            <Show when={props.footer}>{(footer) => <div data-slot="global-dialog-footer">{footer()}</div>}</Show>
          </Content>
        </div>
      </Portal>
    </Root>
  )
}

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: JSX.Element | string
  description?: JSX.Element | string
  details?: JSX.Element | string
  icon?: JSX.Element
  tone?: GlobalDialogTone
  confirmLabel?: string
  cancelLabel?: string
  loading?: boolean
  dismissible?: boolean
  onConfirm: () => void
  onCancel?: () => void
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const tone = () => props.tone ?? "danger"

  const cancel = () => {
    if (props.loading) return
    props.onCancel?.()
    props.onOpenChange(false)
  }

  return (
    <GlobalDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      variant="confirmation"
      size="small"
      tone={tone()}
      icon={props.icon}
      title={props.title}
      description={props.description}
      dismissible={props.dismissible !== false && !props.loading}
      footer={
        <>
          <Button variant="secondary" onClick={cancel} disabled={props.loading}>
            {props.cancelLabel ?? "Cancel"}
          </Button>
          <Button
            variant={tone() === "danger" ? "danger" : "primary"}
            loading={props.loading}
            onClick={() => props.onConfirm()}
          >
            {props.confirmLabel ?? "Confirm"}
          </Button>
        </>
      }
    >
      <Show when={props.details}>
        {(details) => <div data-slot="global-dialog-banner">{details()}</div>}
      </Show>
    </GlobalDialog>
  )
}

export interface ErrorDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: JSX.Element | string
  description?: JSX.Element | string
  details?: JSX.Element | string
  closeLabel?: string
  retryLabel?: string
  loading?: boolean
  onRetry?: () => void
}

export function ErrorDialog(props: ErrorDialogProps) {
  const errorIcon = (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8" />
      <path d="M12 7.5V13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <circle cx="12" cy="16.5" r="1" fill="currentColor" />
    </svg>
  )

  return (
    <GlobalDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      variant="error"
      size="small"
      tone="danger"
      icon={errorIcon}
      title={props.title}
      description={props.description}
      footer={
        <>
          <Show
            when={props.onRetry}
            fallback={
              <Button variant="secondary" onClick={() => props.onOpenChange(false)}>
                {props.closeLabel ?? "Close"}
              </Button>
            }
          >
            {(retry) => (
              <>
                <Button variant="secondary" onClick={() => props.onOpenChange(false)}>
                  {props.closeLabel ?? "Close"}
                </Button>
                <Button variant="primary" loading={props.loading} onClick={retry()}>
                  {props.retryLabel ?? "Retry"}
                </Button>
              </>
            )}
          </Show>
        </>
      }
    >
      <Show when={props.details}>
        {(details) => <div data-slot="global-dialog-banner">{details()}</div>}
      </Show>
    </GlobalDialog>
  )
}

export interface PermissionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: JSX.Element | string
  description?: JSX.Element | string
  details?: JSX.Element | string
  subject?: JSX.Element | string
  denyLabel?: string
  allowOnceLabel?: string
  allowAlwaysLabel?: string
  loading?: boolean
  onDeny: () => void
  onAllowOnce: () => void
  onAllowAlways?: () => void
}

/**
 * Permission decisions stay with the caller's server-backed request; this dialog only collects the
 * answer, and it can never be dismissed with Escape or a backdrop click.
 */
export function PermissionDialog(props: PermissionDialogProps) {
  return (
    <GlobalDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      variant="permission"
      size="small"
      tone="warning"
      dismissible={false}
      icon={
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3L20 6.5V12C20 16.4 16.6 19.8 12 21C7.4 19.8 4 16.4 4 12V6.5L12 3Z" stroke="currentColor" stroke-width="1.8" />
          <path d="M12 9V13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          <circle cx="12" cy="16" r="1" fill="currentColor" />
        </svg>
      }
      title={props.title}
      description={props.description}
      footer={
        <>
          <Button variant="secondary" disabled={props.loading} onClick={() => props.onDeny()}>
            {props.denyLabel ?? "Deny"}
          </Button>
          <Button variant="outline" disabled={props.loading} onClick={() => props.onAllowOnce()}>
            {props.allowOnceLabel ?? "Allow once"}
          </Button>
          <Show when={props.onAllowAlways}>
            {(always) => (
              <Button variant="primary" loading={props.loading} onClick={() => always()()}>
                {props.allowAlwaysLabel ?? "Always allow"}
              </Button>
            )}
          </Show>
        </>
      }
    >
      <Show when={props.details}>
        {(details) => <div data-slot="global-dialog-banner">{details()}</div>}
      </Show>
      <Show when={props.subject}>
        {(subject) => <div data-slot="global-dialog-banner">{subject()}</div>}
      </Show>
    </GlobalDialog>
  )
}
