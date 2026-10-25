import { For, Show, createSignal, onCleanup, onMount, type JSX } from "solid-js"

export interface SettingsMenuItem {
  id: string
  label: string | JSX.Element
  icon?: JSX.Element
  disabled?: boolean
  danger?: boolean
  onClick?: () => void
}

export interface SettingsMenuProps {
  trigger: JSX.Element
  items: readonly (SettingsMenuItem | "divider")[]
  placement?: "bottom-start" | "bottom-end"
  class?: string
}

export function SettingsMenu(props: SettingsMenuProps) {
  const [open, setOpen] = createSignal(false)
  let containerRef: HTMLDivElement | undefined

  onMount(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (containerRef && !containerRef.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", handleDocumentClick)
    onCleanup(() => {
      document.removeEventListener("mousedown", handleDocumentClick)
    })
  })

  return (
    <div ref={containerRef} class={`relative inline-block text-left ${props.class ?? ""}`}>
      <div onClick={() => setOpen(!open())}>{props.trigger}</div>

      <Show when={open()}>
        <div
          role="menu"
          class={`absolute z-50 mt-1 min-w-44 rounded-lg border border-settings-border-subtle bg-settings-surface-card p-1 text-xs shadow-xl font-sans focus:outline-none ${
            props.placement === "bottom-end" ? "right-0" : "left-0"
          }`}
        >
          <For each={props.items}>
            {(item) => {
              if (item === "divider") {
                return <div class="my-1 border-t border-settings-border-subtle" />
              }

              return (
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    if (item.disabled) return
                    item.onClick?.()
                    setOpen(false)
                  }}
                  class={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                    item.danger
                      ? "text-settings-state-error hover:bg-settings-state-error-bg"
                      : "text-settings-text-primary hover:bg-settings-surface-card-hover"
                  }`}
                >
                  {item.icon}
                  <span class="flex-1 truncate">{item.label}</span>
                </button>
              )
            }}
          </For>
        </div>
      </Show>
    </div>
  )
}
