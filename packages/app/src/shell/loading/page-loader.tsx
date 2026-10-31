import { Spinner } from "@openbots/ui/spinner"
import { Show, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { createDelayedLoading } from "./page-loading"
import "./page-loader.css"

/**
 * The application's existing loading symbol, centered in the region it replaces. It carries no
 * visible text: the status is exposed to assistive technology through `role="status"` instead.
 */
export const GlobalPageLoader: Component<{ class?: string; label?: string }> = (props) => {
  const language = useLanguage()

  return (
    <div
      data-component="global-page-loader"
      class={props.class ? `global-page-loader ${props.class}` : "global-page-loader"}
      role="status"
      aria-live="polite"
      aria-label={props.label ?? language.t("loading.page")}
    >
      <span class="global-page-loader-symbol" aria-hidden="true">
        <Spinner />
      </span>
    </div>
  )
}

/**
 * A Suspense fallback that only appears once the wait outlasts the threshold, so a lazy chunk that
 * resolves immediately never flashes the indicator.
 */
export const DelayedPageLoader: Component<{ class?: string; label?: string }> = (props) => {
  const visible = createDelayedLoading(() => true)

  return (
    <Show when={visible()}>
      <GlobalPageLoader class={props.class} label={props.label} />
    </Show>
  )
}
