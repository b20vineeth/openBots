import { Show, onCleanup, onMount, type JSX } from "solid-js"
import { Portal } from "solid-js/web"
import { SettingsIconButton } from "./SettingsButton"
import { SettingsIcon } from "./SettingsIcon"

export interface SettingsDialogProps {
  open: boolean
  onClose: () => void
  title?: string | JSX.Element
  description?: string | JSX.Element
  children?: JSX.Element
  footer?: JSX.Element
  maxWidth?: "sm" | "md" | "lg" | "xl"
}

export function SettingsDialog(props: SettingsDialogProps) {
  let modalRef: HTMLDivElement | undefined

  const maxWidthClass = () => {
    switch (props.maxWidth) {
      case "sm":
        return "max-w-sm"
      case "lg":
        return "max-w-2xl"
      case "xl":
        return "max-w-4xl"
      case "md":
      default:
        return "max-w-lg"
    }
  }

  onMount(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (props.open && e.key === "Escape") {
        e.preventDefault()
        props.onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    onCleanup(() => {
      window.removeEventListener("keydown", onKeyDown)
    })
  })

  return (
    <Show when={props.open}>
      <Portal>
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop */}
          <div
            class="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity duration-200"
            onClick={props.onClose}
            aria-hidden="true"
          />

          {/* Modal Panel */}
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={props.title ? "settings-dialog-title" : undefined}
            aria-describedby={props.description ? "settings-dialog-description" : undefined}
            class={`relative w-full ${maxWidthClass()} transform overflow-hidden rounded-xl border border-settings-border-subtle bg-settings-surface-card p-6 text-left shadow-2xl transition-all font-sans text-settings-text-primary z-10`}
          >
            <div class="flex items-start justify-between gap-4 mb-4">
              <div class="flex flex-col gap-1">
                <Show when={props.title}>
                  <h3 id="settings-dialog-title" class="text-base font-semibold text-settings-text-primary">
                    {props.title}
                  </h3>
                </Show>
                <Show when={props.description}>
                  <p id="settings-dialog-description" class="text-xs text-settings-text-muted">
                    {props.description}
                  </p>
                </Show>
              </div>
              <SettingsIconButton
                label="Close dialog"
                size="sm"
                variant="ghost"
                onClick={props.onClose}
              >
                <SettingsIcon name="close" size="small" />
              </SettingsIconButton>
            </div>

            <div class="mt-2 text-xs">{props.children}</div>

            <Show when={props.footer}>
              <div class="mt-6 flex items-center justify-end gap-2 border-t border-settings-border-subtle pt-4">
                {props.footer}
              </div>
            </Show>
          </div>
        </div>
      </Portal>
    </Show>
  )
}
