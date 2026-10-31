import { createEffect, onCleanup } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import type { RestoreOutcome } from "./restore"

/** How long to wait for the shell's toast region before publishing anyway. */
const REGION_WAIT_MS = 2_000

/**
 * Tells the user when startup could not check the saved conversation because its server did not
 * answer. The saved destination is still stored and is validated again on the next launch, so the
 * only useful action is a retry. Confirmed deletions are not reported: falling back to history or the
 * workspace home is the expected outcome there, and a message would only describe something the user
 * cannot act on.
 */
export function StartupRestoreNotice(props: { outcome: RestoreOutcome | undefined; onRetry: () => void }) {
  const language = useLanguage()

  createEffect(() => {
    if (props.outcome?.reason !== "unavailable") return

    // This component mounts with the window's startup children, before the routed shell renders its
    // toast region, and the region only shows toasts published after it subscribes. Wait for it so
    // the message is not dropped; a shell that never mounts a region still gets the toast.
    //
    // The wait uses timers rather than animation frames: a window can start hidden or occluded, and
    // frames do not run there, which would drop the message exactly when nobody is watching.
    const deadline = performance.now() + REGION_WAIT_MS
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const publish = () => {
      if (disposed) return

      if (!document.querySelector('[data-component="toast-region"]') && performance.now() < deadline) {
        timer = setTimeout(publish, 16)

        return
      }

      showToast({
        variant: "error",
        title: language.t("startup.restore.unavailable.title"),
        description: language.t("startup.restore.unavailable.description"),
        actions: [{ label: language.t("startup.error.retry"), onClick: props.onRetry }],
      })
    }

    timer = setTimeout(publish, 0)
    onCleanup(() => {
      disposed = true
      clearTimeout(timer)
    })
  })

  return null
}
