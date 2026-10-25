import { Show, createSignal, onCleanup, type JSX } from "solid-js"

export interface SettingsTooltipProps {
  content: string | JSX.Element
  children: JSX.Element
  placement?: "top" | "bottom"
}

export function SettingsTooltip(props: SettingsTooltipProps) {
  const [visible, setVisible] = createSignal(false)
  let timeoutId: any

  const show = () => {
    timeoutId = setTimeout(() => setVisible(true), 250)
  }

  const hide = () => {
    clearTimeout(timeoutId)
    setVisible(false)
  }

  onCleanup(() => clearTimeout(timeoutId))

  return (
    <div class="relative inline-flex" onMouseEnter={show} onMouseLeave={hide} onFocusIn={show} onFocusOut={hide}>
      {props.children}
      <Show when={visible() && props.content}>
        <div
          role="tooltip"
          class={`absolute z-50 whitespace-nowrap rounded-md border border-settings-border-subtle bg-settings-surface-elevated px-2 py-1 text-[11px] text-settings-text-primary shadow-md pointer-events-none ${
            props.placement === "bottom"
              ? "top-full mt-1.5 left-1/2 -translate-x-1/2"
              : "bottom-full mb-1.5 left-1/2 -translate-x-1/2"
          }`}
        >
          {props.content}
        </div>
      </Show>
    </div>
  )
}
