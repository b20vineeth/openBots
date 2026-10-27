// @refresh reload

import "./diagnostics"
import "./styles.css"
import { render } from "solid-js/web"
import { api } from "./api"
import { DesktopApp } from "./desktop-app"
import { startDesktopMenu } from "./platform/menu"
import { startDeepLinks } from "./startup/deep-links"
import { requireRendererRoot } from "./startup/root"
import { desktopVersion, initializeSentry } from "./startup/sentry"

const root = requireRendererRoot()

const version = desktopVersion()

startDesktopMenu(api)

startDeepLinks(api)

render(() => <DesktopApp api={api} version={version} />, root)

// The window is hidden until this signal, and Chromium suspends animation frames in hidden windows,
// so requestAnimationFrame would never run. A microtask after the synchronous Solid render is the
// renderer-mounted point; the IPC request itself waits for the port if it is still arriving.
queueMicrotask(() => {
  void api.rendererReady().catch((error) => console.error("[desktop-startup] renderer ready signal failed", error))
})

void initializeSentry(version)
