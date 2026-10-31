import { createEffect, createSignal, onCleanup, type Accessor } from "solid-js"

/**
 * Fast loads render their content directly instead of flashing an indicator. The threshold is a
 * display delay only: nothing waits on it, so content that is ready renders at once.
 */
export const PAGE_LOADER_DELAY_MS = 150

/**
 * True only after `loading` has stayed true for `delay` milliseconds, so an operation that finishes
 * quickly never flashes the indicator. Turning `loading` false clears the timer and the flag
 * immediately, which is what navigation interruption, failure and unmount need.
 */
export function createDelayedLoading(loading: Accessor<boolean>, delay = PAGE_LOADER_DELAY_MS) {
  const [visible, setVisible] = createSignal(false)
  let timer: ReturnType<typeof setTimeout> | undefined

  const clear = () => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
  }

  createEffect(() => {
    if (!loading()) {
      clear()
      setVisible(false)

      return
    }

    if (timer !== undefined || visible()) return
    timer = setTimeout(() => {
      timer = undefined
      setVisible(true)
    }, delay)
  })

  onCleanup(clear)

  return visible
}
