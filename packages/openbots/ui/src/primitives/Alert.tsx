import { Root } from "@kobalte/core/alert"
import { Show, splitProps, type ComponentProps, type JSX } from "solid-js"

export interface AlertProps extends ComponentProps<typeof Root> {
  variant?: "info" | "success" | "warning" | "error"
  title?: string
  action?: JSX.Element
  onDismiss?: () => void
}

export function Alert(props: AlertProps) {
  const [local, rest] = splitProps(props, [
    "variant",
    "title",
    "action",
    "onDismiss",
    "children",
    "class",
    "classList",
  ])

  const variantClass = () => {
    switch (local.variant) {
      case "success":
        return "bg-[var(--ob-state-success-bg,#e8f7f0)] border-[var(--ob-state-success-border,#bbebd4)] text-[var(--ob-state-success-text,#087a4b)]"
      case "warning":
        return "bg-[var(--ob-state-warning-bg,#fef7eb)] border-[var(--ob-state-warning-border,#fde1ad)] text-[var(--ob-state-warning-text,#a15c07)]"
      case "error":
        return "bg-[var(--ob-state-error-bg,#fdf2f2)] border-[var(--ob-state-error-border,#fecaca)] text-[var(--ob-state-error-text,#b91c1c)]"
      case "info":
      default:
        return "bg-[var(--ob-state-info-bg,#e0f2fe)] border-[var(--ob-state-info-border,#bae6fd)] text-[var(--ob-state-info-text,#0369a1)]"
    }
  }

  return (
    <Root
      data-component="alert"
      data-variant={local.variant ?? "info"}
      class={`p-3 rounded-[var(--ob-radius-md,8px)] border flex items-start gap-2.5 text-xs font-sans ${variantClass()} ${local.class ?? ""}`}
      classList={local.classList}
      {...rest}
    >
      <div class="flex-1 min-w-0 flex flex-col gap-0.5">
        <Show when={local.title}>
          <div class="font-semibold text-[13px] leading-tight">{local.title}</div>
        </Show>
        <div class="text-[12px] opacity-90 leading-normal">{local.children}</div>
      </div>
      <Show when={local.action}>
        <div class="shrink-0">{local.action}</div>
      </Show>
      <Show when={local.onDismiss}>
        <button
          type="button"
          aria-label="Dismiss alert"
          onClick={local.onDismiss}
          class="shrink-0 text-current opacity-70 hover:opacity-100 cursor-pointer p-0.5 leading-none text-sm"
        >
          ×
        </button>
      </Show>
    </Root>
  )
}
