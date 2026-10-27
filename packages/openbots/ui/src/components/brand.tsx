import { Show } from "solid-js"
import icon from "../assets/brand/openbots-icon.png"

export type BrandVariant = "icon" | "lockup" | "compact" | "splash" | "error"

// One approved asset, five layouts. Sizes cover the surfaces that render it: a 16px window-chrome
// entry, 32px inline marks, and 64px startup and error screens at 2x DPI.
const variants = {
  icon: { image: "size-8", layout: "inline-flex flex-row items-center gap-2", text: "text-sm font-semibold" },
  lockup: {
    image: "size-8",
    layout: "inline-flex flex-row items-center gap-2.5",
    text: "text-base font-semibold tracking-[-0.01em]",
  },
  compact: { image: "size-4", layout: "inline-flex flex-row items-center gap-2", text: "text-[13px] font-semibold" },
  splash: {
    image: "size-16",
    layout: "flex flex-col items-center gap-6",
    text: "text-[17px] font-semibold tracking-[-0.01em]",
  },
  error: {
    image: "size-16",
    layout: "flex flex-col items-center gap-6",
    text: "text-[17px] font-semibold tracking-[-0.01em]",
  },
} as const satisfies Record<BrandVariant, { image: string; layout: string; text: string }>

/**
 * The single source of OpenBots branding for startup, loading, connection and error surfaces.
 *
 * The icon carries the accessible name when it stands alone; when the lockup also renders its text,
 * the icon is decorative so screen readers announce the product name once. Colors are inherited, so
 * each surface keeps its own theme tokens. `imageClass` replaces the variant's icon sizing, which
 * keeps caller overrides free of conflicting utility classes.
 */
export function BrandLockup(props: {
  variant?: BrandVariant
  text?: string
  label?: string
  class?: string
  imageClass?: string
}) {
  const variant = () => variants[props.variant ?? "icon"]
  const text = () => props.text ?? (props.variant === "lockup" ? "OpenBots" : undefined)

  return (
    <div
      data-component="brand-lockup"
      data-variant={props.variant ?? "icon"}
      class={`${variant().layout} ${props.class ?? ""}`}
    >
      <img
        data-slot="brand-icon"
        src={icon}
        alt={text() ? "" : (props.label ?? "OpenBots")}
        draggable={false}
        class={`${props.imageClass ?? variant().image} shrink-0 select-none object-contain`}
      />
      <Show when={text()}>{(value) => <span data-slot="brand-text" class={variant().text}>{value()}</span>}</Show>
    </div>
  )
}
