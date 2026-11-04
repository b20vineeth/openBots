import type { JSX } from "solid-js"
import "./loading-spinner.css"

/**
 * The application's loading symbol: a ring that rotates while work is pending.
 *
 * It is intentionally wordless and surface-less — callers own the region and the accessible status,
 * so the same element serves a full page, a settings panel and the startup screen. The size is
 * inline rather than a stylesheet value so a caller can shrink it without editing shared CSS.
 */
export function LoadingSpinner(props: { size?: number; class?: string; style?: JSX.CSSProperties }) {
  return (
    <span
      data-component="loading-spinner"
      aria-hidden="true"
      class={props.class}
      style={{ width: `${props.size ?? 40}px`, height: `${props.size ?? 40}px`, ...props.style }}
    />
  )
}
