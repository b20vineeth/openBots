import {
  createSignal,
  createMemo,
  For,
  Show,
  splitProps,
  type ComponentProps,
} from "solid-js"

export interface MultiSelectOption<T = string> {
  value: T
  label: string
  disabled?: boolean
}

export interface MultiSelectProps<T = string>
  extends Omit<ComponentProps<"div">, "onChange"> {
  options: MultiSelectOption<T>[]
  value?: T[]
  defaultValue?: T[]
  onChange?: (value: T[]) => void
  placeholder?: string
  disabled?: boolean
  invalid?: boolean
  searchable?: boolean
}

export function MultiSelect<T = string>(props: MultiSelectProps<T>) {
  const [local, rest] = splitProps(props, [
    "options",
    "value",
    "defaultValue",
    "onChange",
    "placeholder",
    "disabled",
    "invalid",
    "searchable",
    "class",
    "classList",
  ])

  const [internalValue, setInternalValue] = createSignal<T[]>(
    local.defaultValue ?? [],
  )
  const [open, setOpen] = createSignal(false)
  const [search, setSearch] = createSignal("")

  const selected = () =>
    local.value !== undefined ? local.value : internalValue()

  const setSelected = (vals: T[]) => {
    if (local.value === undefined) {
      setInternalValue(vals)
    }
    local.onChange?.(vals)
  }

  const toggleOption = (val: T) => {
    if (local.disabled) return
    const current = selected()
    if (current.includes(val)) {
      setSelected(current.filter((item) => item !== val))
    } else {
      setSelected([...current, val])
    }
  }

  const removeOption = (e: MouseEvent, val: T) => {
    e.stopPropagation()
    if (local.disabled) return
    setSelected(selected().filter((item) => item !== val))
  }

  const filteredOptions = createMemo(() => {
    const q = search().toLowerCase().trim()
    if (!q) return local.options
    return local.options.filter((opt) => opt.label.toLowerCase().includes(q))
  })

  return (
    <div
      data-component="multiselect"
      data-disabled={local.disabled ? "" : undefined}
      data-invalid={local.invalid ? "" : undefined}
      data-open={open() ? "" : undefined}
      classList={{
        "ob-multiselect-container relative inline-block w-full text-left font-sans": true,
        ...(local.classList ?? {}),
        [local.class ?? ""]: !!local.class,
      }}
      {...rest}
    >
      <div
        role="combobox"
        aria-expanded={open()}
        aria-haspopup="listbox"
        tabIndex={local.disabled ? -1 : 0}
        onClick={() => !local.disabled && setOpen(!open())}
        class="ob-multiselect-trigger min-h-[2.25rem] w-full flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-[var(--ob-radius-md,8px)] border border-[var(--ob-border-subtle,#e2e6f0)] bg-[var(--ob-surface-control,#ffffff)] text-[var(--ob-text-primary,#131b2e)] shadow-[var(--ob-shadow-control)] cursor-pointer focus-visible:outline-none focus-visible:border-[var(--ob-border-focus,#1263f1)] focus-visible:ring-1 focus-visible:ring-[var(--ob-border-focus,#1263f1)]"
      >
        <Show
          when={selected().length > 0}
          fallback={
            <span class="text-xs text-[var(--ob-text-muted,#8e9bae)] select-none">
              {local.placeholder ?? "Select options..."}
            </span>
          }
        >
          <For each={selected()}>
            {(val) => {
              const opt = local.options.find((o) => o.value === val)
              const label = opt ? opt.label : String(val)
              return (
                <span class="ob-multiselect-chip inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--ob-radius-sm,4px)] bg-[var(--ob-surface-soft,#f0f5ff)] text-[var(--ob-primary,#1263f1)] border border-[var(--ob-surface-highest,#e5eeff)] text-[11px] font-medium leading-none select-none">
                  <span>{label}</span>
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={`Remove ${label}`}
                    onClick={(e) => removeOption(e, val)}
                    class="hover:opacity-75 cursor-pointer leading-none font-bold"
                  >
                    ×
                  </button>
                </span>
              )
            }}
          </For>
        </Show>
      </div>

      <Show when={open()}>
        <div
          role="listbox"
          aria-multiselectable="true"
          class="ob-multiselect-dropdown absolute z-[var(--ob-layer-dropdown,40)] mt-1 w-full max-h-60 overflow-y-auto rounded-[var(--ob-radius-md,8px)] border border-[var(--ob-border-subtle,#e2e6f0)] bg-[var(--ob-surface-card,#ffffff)] p-1 text-xs shadow-[var(--ob-shadow-dropdown)] focus:outline-none"
        >
          <Show when={local.searchable !== false}>
            <div class="p-1 mb-1 border-b border-[var(--ob-border-subtle,#eef2f8)]">
              <input
                type="text"
                placeholder="Search..."
                value={search()}
                onInput={(e) => setSearch(e.currentTarget.value)}
                onClick={(e) => e.stopPropagation()}
                class="w-full px-2 py-1 text-xs rounded border border-[var(--ob-border-subtle,#e2e6f0)] bg-[var(--ob-surface-control,#ffffff)] text-[var(--ob-text-primary,#131b2e)] focus:outline-none focus:border-[var(--ob-border-focus,#1263f1)]"
              />
            </div>
          </Show>
          <For
            each={filteredOptions()}
            fallback={
              <div class="px-3 py-2 text-xs text-[var(--ob-text-muted,#8e9bae)] text-center select-none">
                No options found
              </div>
            }
          >
            {(opt) => {
              const isChecked = () => selected().includes(opt.value)
              return (
                <div
                  role="option"
                  aria-selected={isChecked()}
                  aria-disabled={opt.disabled}
                  onClick={() => !opt.disabled && toggleOption(opt.value)}
                  class={`flex items-center justify-between px-2.5 py-1.5 rounded-[var(--ob-radius-sm,4px)] cursor-pointer transition-colors ${
                    opt.disabled
                      ? "opacity-50 cursor-not-allowed text-[var(--ob-text-muted,#8e9bae)]"
                      : isChecked()
                        ? "bg-[var(--ob-surface-soft,#f0f5ff)] text-[var(--ob-primary,#1263f1)] font-medium"
                        : "text-[var(--ob-text-primary,#131b2e)] hover:bg-[var(--ob-surface-hover,#f0f5ff)]"
                  }`}
                >
                  <span>{opt.label}</span>
                  <Show when={isChecked()}>
                    <span class="text-xs text-[var(--ob-primary,#1263f1)]">✓</span>
                  </Show>
                </div>
              )
            }}
          </For>
        </div>
      </Show>
    </div>
  )
}
