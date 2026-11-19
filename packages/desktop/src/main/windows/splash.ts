import path from "node:path"
import { app, BrowserWindow, ipcMain, nativeTheme } from "electron"
import { SplashCloseChannel, SplashRetryChannel } from "../../shared/splash-ipc"
import { storedBackgroundColor } from "./defaults"
import { wireDevToolsGuards } from "./security"
import { OPENBOTS_LOGO_DATA_URI } from "./logo-asset"

let splashWindow: BrowserWindow | undefined

let splashClosing = false

let splashActionsWired = false

let splashWatchdog: ReturnType<typeof setTimeout> | undefined

// Catastrophic startup failures, such as a renderer that never executes or an IPC port that never
// arrives, can leave the splash visible forever. This is a failure threshold, not a startup delay.
const SPLASH_FAILURE_TIMEOUT_MS = 60_000

export function getSplashWindow(): BrowserWindow | undefined {
  if (splashWindow && !splashWindow.isDestroyed()) return splashWindow

  return undefined
}

export function createSplashWindow(): BrowserWindow {
  if (splashWindow && !splashWindow.isDestroyed()) return splashWindow

  wireSplashActions()

  const win = new BrowserWindow({
    width: 420,
    height: 260,
    center: true,
    resizable: false,
    movable: true,
    frame: false,
    transparent: true,
    alwaysOnTop: false,
    skipTaskbar: true,
    show: false,
    backgroundColor: "#00000000",
    // macOS draws the window-server shadow around the whole window rectangle, not around the
    // card's 18px radius, so a transparent frameless window shows a dark box behind its rounded
    // corners that still lingers after the content changes. Windows does not paint a native
    // shadow for transparent windows, so the CSS shadow is the only depth there today.
    hasShadow: process.platform !== "darwin",
    webPreferences: {
      preload: path.join(import.meta.dirname, "../preload/splash.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })

  splashWindow = win
  splashClosing = false
  wireDevToolsGuards(win)

  win.once("ready-to-show", () => {
    if (!win.isDestroyed()) win.show()
  })

  win.on("closed", () => {
    clearSplashWatchdog()

    if (splashWindow === win) {
      splashWindow = undefined
      splashClosing = false
    }
  })

  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml())}`)
  splashWatchdog = setTimeout(() => {
    splashWatchdog = undefined

    if (splashWindow !== win || win.isDestroyed()) return
    showSplashError("Startup is taking longer than expected. Retry to restart the editor.")
  }, SPLASH_FAILURE_TIMEOUT_MS)

  return win
}

export function closeSplashWindow(): void {
  if (!splashWindow || splashWindow.isDestroyed() || splashClosing) return
  clearSplashWatchdog()
  splashClosing = true

  const win = splashWindow

  const close = () => {
    try {
      win.close()
    } catch {
      // Window may already be closed or destroyed
    }
  }

  // The splash normally lives for a fraction of a second, which is too short for an automated
  // measurement. A test may hold it open; production leaves this unset and closes immediately.
  const holdMs = Number(process.env.openbots_DESKTOP_SPLASH_HOLD_MS ?? 0)

  if (Number.isFinite(holdMs) && holdMs > 0) {
    setTimeout(close, holdMs)

    return
  }

  close()
}

export function showSplashError(errorDesc: string): void {
  if (!splashWindow || splashWindow.isDestroyed()) return
  clearSplashWatchdog()
  const html = splashErrorHtml(errorDesc)
  void splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
}

function clearSplashWatchdog() {
  clearTimeout(splashWatchdog)
  splashWatchdog = undefined
}

// Retry restarts the app rather than reloading this data URL, so it also recovers a renderer that
// never reached the point of reporting readiness.
function wireSplashActions() {
  if (splashActionsWired) return
  splashActionsWired = true

  ipcMain.on(SplashRetryChannel, (event) => {
    if (!splashWindow || splashWindow.isDestroyed() || event.sender !== splashWindow.webContents) return
    app.relaunch()
    app.exit(0)
  })
  ipcMain.on(SplashCloseChannel, (event) => {
    if (!splashWindow || splashWindow.isDestroyed() || event.sender !== splashWindow.webContents) return
    app.quit()
  })
}

export function splashHtml(): string {
  return `<!DOCTYPE html>
<html lang="en" data-tone="${splashTone()}" data-platform="${process.platform}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>OpenBots Editor</title>
  <style>
    :root {
      --bg: #f7f8fc;
      --border: rgba(0, 0, 0, 0.08);
      --shadow: 0 16px 36px rgba(0, 0, 0, 0.16), 0 4px 12px rgba(0, 0, 0, 0.08);
      --title: #1a1a1a;
      --text: #737373;
      --spinner-track: rgba(0, 0, 0, 0.08);
      --spinner-head: #6558dc;
    }
    :root[data-tone="dark"] {
      --bg: #101118;
      --border: rgba(255, 255, 255, 0.1);
      --shadow: 0 20px 48px rgba(0, 0, 0, 0.6), 0 6px 16px rgba(0, 0, 0, 0.35);
      --title: #f2f2f2;
      --text: #a1a1a6;
      --spinner-track: rgba(255, 255, 255, 0.12);
      --spinner-head: #8b82f6;
    }
    /* macOS draws no window shadow for this window (see hasShadow in createSplashWindow), so the
       card's shadow is the only depth. It must stay inside the 10px transparent gutter around the
       400x240 card: the desktop shadow's 36px blur is clipped into a hard rectangle at the window
       bounds, which reads as a second frame behind the card. */
    :root[data-platform="darwin"] {
      --shadow: 0 2px 8px rgba(0, 0, 0, 0.14), 0 1px 3px rgba(0, 0, 0, 0.06);
    }
    :root[data-platform="darwin"][data-tone="dark"] {
      --shadow: 0 2px 8px rgba(0, 0, 0, 0.55), 0 1px 3px rgba(0, 0, 0, 0.3);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      background: transparent;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      user-select: none;
      -webkit-user-select: none;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .splash-card {
      width: 400px;
      height: 240px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 18px;
      box-shadow: var(--shadow);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px;
      -webkit-app-region: drag;
    }
    .logo-container {
      margin-bottom: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .logo-img {
      width: 46px;
      height: 46px;
      object-fit: contain;
      pointer-events: none;
    }
    .brand-title {
      font-size: 16px;
      font-weight: 600;
      color: var(--title);
      margin-bottom: 4px;
      letter-spacing: -0.01em;
    }
    /* The same 20px box and 2px stroke as the shared loading symbol, so startup and page waits
       match. This document is isolated from the application stylesheet, so the values are mirrored
       here and asserted against the component's constants by startup-splash.test.ts. */
    .spinner {
      width: 20px;
      height: 20px;
      margin-top: 12px;
      box-sizing: border-box;
      border: 2px solid var(--spinner-track);
      border-top-color: var(--spinner-head);
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    @media (prefers-reduced-motion: reduce) {
      .spinner {
        animation: none;
        border-top-color: var(--text);
      }
    }
  </style>
</head>
<body>
  <div class="splash-card">
    <div class="logo-container">
      <img src="${OPENBOTS_LOGO_DATA_URI}" class="logo-img" alt="OpenBots" />
    </div>
    <div class="brand-title">OpenBots Editor</div>
    <div class="spinner" role="status" aria-label="Starting OpenBots"></div>
  </div>
</body>
</html>`
}

export function splashErrorHtml(detail: string): string {
  const sanitized = detail
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")

  return `<!DOCTYPE html>
<html lang="en" data-tone="${splashTone()}" data-platform="${process.platform}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Startup Failed · OpenBots Editor</title>
  <style>
    :root {
      --bg: #ffffff;
      --border: rgba(0, 0, 0, 0.08);
      --shadow: 0 16px 36px rgba(0, 0, 0, 0.16), 0 4px 12px rgba(0, 0, 0, 0.08);
      --title: #1a1a1a;
      --text: #737373;
      --error-color: #d93829;
      --btn-bg: #f2f2f2;
      --btn-text: #1a1a1a;
      --btn-hover: #e5e5e5;
    }
    :root[data-tone="dark"] {
      --bg: #101118;
      --border: rgba(255, 255, 255, 0.1);
      --shadow: 0 20px 48px rgba(0, 0, 0, 0.6), 0 6px 16px rgba(0, 0, 0, 0.35);
      --title: #f2f2f2;
      --text: #a1a1a6;
      --error-color: #e54839;
      --btn-bg: #2c2c2e;
      --btn-text: #f2f2f2;
      --btn-hover: #3a3a3c;
    }
    /* Same gutter budget as the startup splash: this document fills the same transparent 420x260
       window, so an oversized shadow would be clipped into a rectangle on macOS. */
    :root[data-platform="darwin"] {
      --shadow: 0 2px 8px rgba(0, 0, 0, 0.14), 0 1px 3px rgba(0, 0, 0, 0.06);
    }
    :root[data-platform="darwin"][data-tone="dark"] {
      --shadow: 0 2px 8px rgba(0, 0, 0, 0.55), 0 1px 3px rgba(0, 0, 0, 0.3);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      background: transparent;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      user-select: none;
      -webkit-user-select: none;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .splash-card {
      width: 400px;
      height: 240px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 18px;
      box-shadow: var(--shadow);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 20px 24px;
      text-align: center;
      -webkit-app-region: drag;
    }
    .logo-container {
      margin-bottom: 12px;
    }
    .logo-img {
      width: 40px;
      height: 40px;
      object-fit: contain;
    }
    .error-title {
      font-size: 15px;
      font-weight: 600;
      color: var(--error-color);
      margin-bottom: 4px;
    }
    .error-desc {
      font-size: 12px;
      color: var(--text);
      margin-bottom: 16px;
      max-height: 48px;
      overflow-y: auto;
      line-height: 1.4;
      word-break: break-word;
    }
    .actions {
      display: flex;
      gap: 10px;
      -webkit-app-region: no-drag;
    }
    button {
      padding: 6px 16px;
      border-radius: 6px;
      border: none;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      background: var(--btn-bg);
      color: var(--btn-text);
      transition: background 0.15s ease;
    }
    button:hover {
      background: var(--btn-hover);
    }
  </style>
</head>
<body>
  <div class="splash-card">
    <div class="logo-container">
      <img src="${OPENBOTS_LOGO_DATA_URI}" class="logo-img" alt="OpenBots" />
    </div>
    <div class="error-title">Startup Failed</div>
    <div class="error-desc">${sanitized}</div>
    <div class="actions">
      <button onclick="window.openbotsSplash?.retry()">Retry</button>
      <button onclick="window.openbotsSplash?.close()">Close</button>
    </div>
  </div>
</body>
</html>`
}

function splashTone(): "light" | "dark" {
  const stored = storedBackgroundColor()
  const match = /^#([0-9a-f]{6})$/i.exec(stored.trim())

  if (!match) return nativeTheme.shouldUseDarkColors ? "dark" : "light"

  const value = Number.parseInt(match[1], 16)
  const luminance = 0.2126 * ((value >> 16) & 0xff) + 0.7152 * ((value >> 8) & 0xff) + 0.0722 * (value & 0xff)

  return luminance < 128 ? "dark" : "light"
}
