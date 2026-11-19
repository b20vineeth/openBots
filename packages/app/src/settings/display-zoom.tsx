import { createEffect, on } from "solid-js"
import { usePlatform } from "@/runtime/platform/platform"
import { zoomFactor, zoomPercent } from "@/settings/display"
import { useSettings } from "@/settings/model"

/**
 * Bridges the stored application zoom and the native window factor, so the
 * Settings slider, the keyboard shortcuts, and the native View menu stay in
 * sync without adding a second zoom controller.
 */
export function DisplayZoom() {
  const platform = usePlatform()
  const settings = useSettings()

  createEffect(
    on(
      () => settings.appearance.zoom(),
      (percent) => {
        if (platform.platform !== "desktop" || !platform.setZoom) return
        const next = zoomFactor(percent)
        const current = platform.webviewZoom?.()

        if (current !== undefined && Math.abs(current - next) < 0.001) return

        void platform.setZoom(next)
      },
    ),
  )

  createEffect(
    on(
      () => platform.webviewZoom?.(),
      (factor) => {
        if (platform.platform !== "desktop" || factor === undefined) return
        if (!settings.ready()) return

        const percent = zoomPercent(factor)

        if (percent === settings.appearance.zoom()) return

        settings.appearance.setZoom(percent)
      },
      { defer: true },
    ),
  )

  return null
}
