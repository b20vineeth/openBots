import type { JSX } from "solid-js"
import "./loading-spinner.css"

/** The one circular-wait standard, shared by the app, the web surface and the Electron splash. */
export const SPINNER_SIZE = 20

export const SPINNER_BORDER_WIDTH = 2

/**
 * The application's loading symbol: a ring that rotates while work is pending.
 *
 * It is intentionally wordless and surface-less — callers own the region and the accessible status,
 * so the same element serves a full page, a settings panel and the startup screen. The box and
 * stroke are fixed here rather than offered as options: a caller that shrinks the ring makes one
 * wait look different from the next, which is what this standard exists to prevent.
 */
export function LoadingSpinner(props: { class?: string; style?: JSX.CSSProperties }) {
  return (
    <span
      data-component="loading-spinner"
      aria-hidden="true"
      class={props.class}
      style={{
        width: `${SPINNER_SIZE}px`,
        height: `${SPINNER_SIZE}px`,
        "border-width": `${SPINNER_BORDER_WIDTH}px`,
        ...props.style,
      }}
    />
  )
}
