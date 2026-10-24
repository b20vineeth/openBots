import type { BrowserWindow } from "electron"
import { SidecarCredentials } from "../service/sidecar-credentials"
import { addRendererHeaders, hasHeader, upsertHeader } from "./headers"
import { isRendererUrl } from "./scheme"

const rendererPermissions = new Set(["clipboard-sanitized-write", "notifications"])

const BLOCKED_OPENCODE_PATTERNS = [
  "*://*.opencode.ai/*",
  "*://opencode.ai/*",
  "*://*.opncd.ai/*",
  "*://opncd.ai/*",
]

export function wireNetworkEnforcement(win: BrowserWindow) {
  // Fail-closed enforcement: cancel any request targeting OpenCode-owned hosts before headers or payloads transmit.
  win.webContents.session.webRequest.onBeforeRequest(
    { urls: BLOCKED_OPENCODE_PATTERNS },
    (details, callback) => {
      callback({ cancel: true })
    },
  )
}

export function allowRendererPermissions(win: BrowserWindow) {
  const webContentsId = win.webContents.id
  win.webContents.session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    callback(
      rendererPermissions.has(permission) && isRendererUrl(details.requestingUrl) && webContents.id === webContentsId,
    )
  })
  win.webContents.session.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    if (!rendererPermissions.has(permission)) return false

    if (webContents && webContents.id !== webContentsId) return false

    return isRendererUrl(details.requestingUrl) || isRendererUrl(requestingOrigin)
  })
}

export function wireNavigationPolicy(win: BrowserWindow, openExternalURL: (url: string) => unknown) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isRendererUrl(url)) openExternalURL(url)

    return { action: "deny" }
  })
  win.webContents.on("will-navigate", (event, url) => {
    if (isRendererUrl(url)) return
    event.preventDefault()
    openExternalURL(url)
  })
}

export function wireRendererHeaders(win: BrowserWindow) {
  // The renderer sends sidecar requests without credentials, so its GETs are CORS-simple and need no
  // preflight. Electron applies these listeners in Chromium's extraHeaders mode, after the CORS
  // decision, so adding Authorization here does not reintroduce one.
  //
  // Only the renderer's own top-level frame is credentialed. Other content in this session (web views,
  // embedded pages) can reach the same loopback origin and must not inherit its access. Requests with
  // no frame, such as from a service worker, are not credentialed either; the renderer registers none.
  win.webContents.session.webRequest.onBeforeSendHeaders(
    { urls: ["http://127.0.0.1/*", "http://localhost/*"] },
    (details, callback) => {
      const frame = details.frame
      const renderer = !!frame && frame.parent === null && isRendererUrl(frame.url)
      const authorization = renderer && SidecarCredentials.authorization(SidecarCredentials.get(), details.url)

      if (authorization && !hasHeader(details.requestHeaders, "Authorization")) {
        upsertHeader(details.requestHeaders, "Authorization", authorization)
      }

      callback({ requestHeaders: details.requestHeaders })
    },
  )
  win.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = details.responseHeaders ?? {}
    addRendererHeaders(responseHeaders, { document: isRendererUrl(details.url, true) })
    callback({ responseHeaders })
  })
}


export function isInspectionInput(input: {
  type: string
  key: string
  code?: string
  control?: boolean
  meta?: boolean
  alt?: boolean
  shift?: boolean
}): boolean {
  if (input.type !== 'keyDown') return false

  const key = input.key.toLowerCase()
  const code = input.code ? input.code.toLowerCase() : ''

  // F12 (all platforms)
  if (key === 'f12' || code === 'f12') return true

  // macOS shortcuts: Cmd+Alt+I, Cmd+Alt+J, Cmd+Alt+C, Cmd+Alt+U
  if (input.meta && input.alt) {
    if (
      key === 'i' ||
      key === 'j' ||
      key === 'c' ||
      key === 'u' ||
      code === 'keyi' ||
      code === 'keyj' ||
      code === 'keyc' ||
      code === 'keyu'
    ) {
      return true
    }
  }

  // Windows / Linux shortcuts: Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C
  if (input.control && input.shift) {
    if (
      key === 'i' ||
      key === 'j' ||
      key === 'c' ||
      code === 'keyi' ||
      code === 'keyj' ||
      code === 'keyc'
    ) {
      return true
    }
  }

  // Windows / Linux View Source: Ctrl+U
  if (input.control && !input.alt && (key === 'u' || code === 'keyu')) {
    return true
  }

  return false
}

export function wireDevToolsGuards(win: BrowserWindow) {
  win.webContents.on('before-input-event', (event, input) => {
    if (isInspectionInput(input)) {
      event.preventDefault()
    }
  })

  // Fail-safe: if DevTools is opened through any mechanism, close it immediately.
  win.webContents.on('devtools-opened', () => {
    win.webContents.closeDevTools()
  })
}
