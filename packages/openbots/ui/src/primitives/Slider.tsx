import { Root, Track, Fill, Thumb, Label, ValueLabel } from "@kobalte/core/slider"
import { splitProps, Show, type ComponentProps } from "solid-js"

export interface SliderProps extends ComponentProps<typeof Root> {
  label?: string
  showValue?: boolean
}

export function Slider(props: SliderProps) {
  const [local, rest] = splitProps(props, [
    "label",
    "showValue",
    "class",
    "classList",
  ])

  return (
    <Root
      data-component="slider"
      class="w-full flex flex-col gap-1.5 font-sans"
      classList={{
        ...(local.classList ?? {}),
        [local.class ?? ""]: !!local.class,
      }}
      {...rest}
    >
      <Show when={local.label || local.showValue}>
        <div class="flex items-center justify-between text-xs font-medium text-[var(--ob-text-secondary,#52617a)] select-none">
          <Show when={local.label}>
            <Label>{local.label}</Label>
          </Show>
          <Show when={local.showValue}>
            <ValueLabel class="text-[11px] text-[var(--ob-text-muted,#8e9bae)]" />
          </Show>
        </div>
      </Show>
      <Track class="relative h-1.5 w-full rounded-[var(--ob-radius-pill,9999px)] bg-[var(--ob-border-subtle,#e2e6f0)] cursor-pointer">
        <Fill class="absolute h-full rounded-[var(--ob-radius-pill,9999px)] bg-[var(--ob-primary,#1263f1)]" />
        <Thumb class="block w-4 h-4 rounded-full bg-[var(--ob-surface-card,#ffffff)] border-2 border-[var(--ob-primary,#1263f1)] shadow-[var(--ob-shadow-control)] focus:outline-none focus:ring-2 focus:ring-[var(--ob-border-focus,#1263f1)] focus:ring-offset-1 cursor-grab active:cursor-grabbing -top-1.25" />
      </Track>
    </Root>
  )
}
