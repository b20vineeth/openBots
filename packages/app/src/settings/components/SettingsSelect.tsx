import { For, Show, createSignal, onCleanup, onMount, type JSX } from "solid-js"
import { SettingsIcon } from "./SettingsIcon"

export interface SettingsSelectOption<T = string> {
  value: T
  label: string
  description?: string
  disabled?: boolean
  icon?: JSX.Element
}

export interface SettingsSelectProps<T = string> {
  options: readonly (T | SettingsSelectOption<T>)[]
  current?: T
  onSelect?: (value: T) => void
  onHighlight?: (value: T | undefined) => void
  label?: (option: T) => string
  value?: (option: T) => string
  placeholder?: string
  disabled?: boolean
  class?: string
  placement?: "bottom-start" | "bottom-end"
  gutter?: number
  "data-action"?: string
  id?: string
  "aria-label"?: string
}

export function SettingsSelect<T = string>(props: SettingsSelectProps<T>) {
  const [open, setOpen] = createSignal(false)
  const [highlightedIndex, setHighlightedIndex] = createSignal(-1)
  let containerRef: HTMLDivElement | undefined
  let triggerRef: HTMLButtonElement | undefined
  let listboxRef: HTMLUListElement | undefined

  const getOptionValue = (opt: any): T => {
    if (opt && typeof opt === "object" && "value" in opt) return opt.value
    return opt
  }

  const getOptionLabel = (opt: any): string => {
    if (props.label) return props.label(getOptionValue(opt))
    if (opt && typeof opt === "object" && "label" in opt) return opt.label
    return String(opt)
  }

  const currentLabel = () => {
    if (props.current === undefined) return props.placeholder ?? "Select..."
    const found = (props.options as any[]).find((opt) => {
      const val = getOptionValue(opt)
      if (val === props.current) return true
      if (props.value && props.current !== undefined) {
        return props.value(val) === props.value(props.current as T)
      }
      return false
    })
    if (found !== undefined) return getOptionLabel(found)
    return props.label ? props.label(props.current) : String(props.current)
  }

  const close = () => {
    setOpen(false)
    setHighlightedIndex(-1)
  }

  const handleSelect = (val: T) => {
    if (props.disabled) return
    props.onSelect?.(val)
    close()
    triggerRef?.focus()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (props.disabled) return
    if (!open()) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault()
        setOpen(true)
        const idx = (props.options as any[]).findIndex((opt) => getOptionValue(opt) === props.current)
        setHighlightedIndex(idx >= 0 ? idx : 0)
      }
      return
    }

    const count = props.options.length
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setHighlightedIndex((prev) => (prev + 1) % count)
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setHighlightedIndex((prev) => (prev - 1 + count) % count)
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      if (highlightedIndex() >= 0 && highlightedIndex() < count) {
        const selected = (props.options as any[])[highlightedIndex()]
        handleSelect(getOptionValue(selected))
      }
    } else if (e.key === "Escape") {
      e.preventDefault()
      close()
      triggerRef?.focus()
    }
  }

  onMount(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (containerRef && !containerRef.contains(e.target as Node)) {
        close()
      }
    }
    document.addEventListener("mousedown", handleDocumentClick)
    onCleanup(() => {
      document.removeEventListener("mousedown", handleDocumentClick)
    })
  })

  return (
    <div
      ref={containerRef}
      data-component="settings-select"
      class={`relative inline-block w-full text-left font-sans ${props.class ?? ""}`}
      onKeyDown={onKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        id={props.id}
        data-action={props["data-action"]}
        data-slot="settings-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-label={props["aria-label"]}
        disabled={props.disabled}
        onClick={() => {
          if (props.disabled) return
          setOpen(!open())
          if (!open()) setHighlightedIndex(-1)
        }}
        class="inline-flex w-full items-center justify-between rounded-lg border border-settings-border-subtle bg-settings-surface-card px-3 py-1.5 text-xs text-settings-text-primary shadow-sm hover:bg-settings-surface-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-settings-border-focus disabled:cursor-not-allowed disabled:opacity-50 transition-colors cursor-pointer"
      >
        <span class="truncate">{currentLabel()}</span>
        <SettingsIcon name="chevron-down" size="small" class={`ml-2 text-settings-text-muted transition-transform duration-200 ${open() ? "rotate-180" : ""}`} />
      </button>

      <Show when={open()}>
        <ul
          ref={listboxRef}
          data-slot="settings-select-menu"
          role="listbox"
          tabIndex={-1}
          class={`absolute z-50 mt-1 max-h-60 w-full min-w-[160px] overflow-auto rounded-lg border border-settings-border-subtle bg-settings-surface-card p-1 text-xs shadow-lg focus:outline-none ${
            props.placement === "bottom-end" ? "right-0" : "left-0"
          }`}
        >
          <For each={props.options as any[]}>
            {(opt, idx) => {
              const val = getOptionValue(opt)
              const lbl = getOptionLabel(opt)
              const isSelected = () => {
                if (val === props.current) return true
                if (props.value && props.current !== undefined) {
                  return props.value(val) === props.value(props.current)
                }
                return false
              }
              const isHighlighted = () => idx() === highlightedIndex()

              return (
                <li
                  data-slot="settings-select-option"
                  data-selected={isSelected() ? "true" : undefined}
                  data-highlighted={isHighlighted() ? "true" : undefined}
                  role="option"
                  aria-selected={isSelected()}
                  onClick={() => handleSelect(val)}
                  onMouseEnter={() => {
                    setHighlightedIndex(idx())
                    props.onHighlight?.(val)
                  }}
                  class={`relative flex cursor-pointer select-none items-center justify-between rounded-md px-2.5 py-1.5 text-settings-text-primary transition-colors ${
                    isHighlighted()
                      ? "bg-settings-surface-card-hover text-settings-accent-primary font-medium"
                      : isSelected()
                      ? "bg-settings-surface-elevated font-medium"
                      : ""
                  }`}
                >
                  <span class="truncate">{lbl}</span>
                  <Show when={isSelected()}>
                    <SettingsIcon name="check" size="small" class="ml-2 text-settings-accent-primary" />
                  </Show>
                </li>
              )
            }}
          </For>
        </ul>
      </Show>
    </div>
  )
}
