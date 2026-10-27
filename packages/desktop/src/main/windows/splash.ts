import { BrowserWindow } from "electron"
import { wireDevToolsGuards } from './security'
import { OPENBOTS_LOGO_DATA_URI } from "./logo-asset"

let splashWindow: BrowserWindow | undefined
let splashClosing = false

export function getSplashWindow(): BrowserWindow | undefined {
  if (splashWindow && !splashWindow.isDestroyed()) return splashWindow
  return undefined
}

export function createSplashWindow(): BrowserWindow {
  if (splashWindow && !splashWindow.isDestroyed()) return splashWindow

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
    hasShadow: true,
    webPreferences: {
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
    if (splashWindow === win) {
      splashWindow = undefined
      splashClosing = false
    }
  })

  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml())}`)
  return win
}

export function closeSplashWindow(): void {
  if (!splashWindow || splashWindow.isDestroyed() || splashClosing) return
  splashClosing = true
  const win = splashWindow
  try {
    win.close()
  } catch {
    // Window may already be closed or destroyed
  }
}

export function showSplashError(errorDesc: string): void {
  if (!splashWindow || splashWindow.isDestroyed()) return
  const html = splashErrorHtml(errorDesc)
  void splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
}

export function splashHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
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
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #101118;
        --border: rgba(255, 255, 255, 0.1);
        --shadow: 0 20px 48px rgba(0, 0, 0, 0.6), 0 6px 16px rgba(0, 0, 0, 0.35);
        --title: #f2f2f2;
        --text: #a1a1a6;
        --spinner-track: rgba(255, 255, 255, 0.12);
        --spinner-head: #8b82f6;
      }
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
      margin-bottom: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .logo-img {
      width: 58px;
      height: 58px;
      object-fit: contain;
      pointer-events: none;
    }
    .status-title {
      font-size: 16px;
      font-weight: 600;
      color: var(--title);
      margin-bottom: 4px;
      letter-spacing: -0.01em;
    }
    .status-desc {
      font-size: 13px;
      color: var(--text);
      margin-bottom: 18px;
    }
    .spinner {
      width: 20px;
      height: 20px;
      border: 2px solid var(--spinner-track);
      border-top-color: var(--spinner-head);
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
  </style>
</head>
<body>
  <div class="splash-card">
    <div class="logo-container">
      <img src="${OPENBOTS_LOGO_DATA_URI}" class="logo-img" alt="OpenBots" />
    </div>
    <div class="status-title">Preparing workspace...</div>
    <div class="status-desc">Loading editor components</div>
    <div class="spinner"></div>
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
<html lang="en">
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
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #1c1c1e;
        --border: rgba(255, 255, 255, 0.1);
        --shadow: 0 20px 48px rgba(0, 0, 0, 0.6), 0 6px 16px rgba(0, 0, 0, 0.35);
        --title: #f2f2f2;
        --text: #a1a1a6;
        --error-color: #e54839;
        --btn-bg: #2c2c2e;
        --btn-text: #f2f2f2;
        --btn-hover: #3a3a3c;
      }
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
      width: 44px;
      height: 44px;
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
      <button onclick="window.location.reload()">Retry</button>
      <button onclick="window.close()">Close</button>
    </div>
  </div>
</body>
</html>`
}
