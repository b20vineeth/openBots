import type { TitleBarOverlay } from "electron"

/**
 * Native window chrome shared by the early restored window and every later window.
 *
 * macOS keeps the native traffic lights in the standard hiddenInset position. Custom
 * trafficLightPosition values are only supported with titleBarStyle: "hidden" and would
 * make the controls drift from the approved titlebar alignment.
 */
export function windowFrameOptions(platform: NodeJS.Platform, overlay: TitleBarOverlay) {
  if (platform === "darwin") return { titleBarStyle: "hiddenInset" as const }

  if (platform === "win32")
    return { frame: false, titleBarStyle: "hidden" as const, titleBarOverlay: overlay }

  return {}
}
