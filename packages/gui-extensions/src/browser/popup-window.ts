// Popup window geometry and toolbar markup. Electron-free so both stay unit-testable under Bun.

/** The height of the toolbar the page sits below. */
export const POPUP_TOOLBAR_HEIGHT = 44

export type PopupAction = "back" | "forward" | "reload" | "close" | "external" | "retry"

/** The action a toolbar hash names, e.g. `#back-3`; the counter lets the same action fire twice. */
export function popupAction(hash: string): PopupAction | undefined {
  const action = hash.replace(/^#/, "").replace(/-\d+$/, "")

  return action === "back" ||
    action === "forward" ||
    action === "reload" ||
    action === "close" ||
    action === "external" ||
    action === "retry"
    ? action
    : undefined
}

/**
 * The size a popup gets, kept inside the display the opener is on. A page may ask for any size, so
 * every dimension is clamped to a usable window before the window is created.
 */
export function popupSize(
  request: { readonly width?: number; readonly height?: number } | undefined,
  area: { readonly width: number; readonly height: number },
) {
  const clamp = (value: number | undefined, fallback: number, min: number, max: number) =>
    Math.round(Math.min(Math.max(value || fallback, min), Math.max(1, max)))

  return {
    width: clamp(request?.width, 960, 420, area.width),
    height: clamp(request?.height, 720, 320, area.height),
  }
}

/** Centers a popup in the display the opener is on. */
export function popupPosition(
  size: { readonly width: number; readonly height: number },
  area: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
) {
  return {
    x: Math.round(area.x + (area.width - size.width) / 2),
    y: Math.round(area.y + (area.height - size.height) / 2),
  }
}

/**
 * The toolbar document, loaded as a data URL so a popup needs no bundled renderer or preload. It is
 * trusted, static markup: toolbar buttons only change the fragment, and main turns that fragment into
 * an action. State arrives through `__openbots.update`, never through a page the website controls.
 */
export function popupToolbarHTML() {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">
<meta name="color-scheme" content="light dark">
<style>
:root{color-scheme:light dark;--bar:#f6f6f7;--text:#1d1d22;--muted:#67676f;--line:#e2e2e7;--hover:#eaeaef;--press:#dcdce3;--card:#ffffff;--danger:#b42318;--progress:#3b82f6}
:root[data-theme="dark"]{--bar:#1b1b20;--text:#ececf1;--muted:#9a9aa6;--line:#2d2d35;--hover:#2a2a33;--press:#35353f;--card:#222228;--danger:#ff7b6f;--progress:#60a5fa}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bar);color:var(--text);font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden;user-select:none}
.bar{height:${POPUP_TOOLBAR_HEIGHT}px;display:flex;align-items:center;gap:6px;padding:0 8px;border-bottom:1px solid var(--line);background:var(--bar);-webkit-app-region:drag}
.button{-webkit-app-region:no-drag;display:grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--text);cursor:default}
.button:hover:not(:disabled){background:var(--hover)}
.button:active:not(:disabled){background:var(--press)}
.button:disabled{opacity:.35}
.button:focus-visible{outline:2px solid var(--progress);outline-offset:1px}
.favicon{width:16px;height:16px;flex:none;border-radius:3px}
.favicon[hidden]{display:none}
.identity{display:flex;align-items:center;gap:6px;min-width:0;flex:1;-webkit-app-region:no-drag}
.title{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:45%}
.address{color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.spacer{width:2px}
#progress{position:fixed;left:0;top:${POPUP_TOOLBAR_HEIGHT}px;height:2px;width:0;background:var(--progress);opacity:0;transition:width .2s ease,opacity .2s ease;z-index:2}
body.loading #progress{width:75%;opacity:1;animation:slide 1.2s ease-in-out infinite}
@keyframes slide{0%{transform:translateX(-100%)}100%{transform:translateX(140%)}}
#error{position:fixed;inset:${POPUP_TOOLBAR_HEIGHT}px 0 0;display:none;place-items:center;background:var(--card);color:var(--text);padding:24px}
body.error #error{display:grid}
.error-card{max-width:420px;text-align:center}
.error-card h1{margin:0 0 6px;font-size:16px}
.error-card p{margin:0 0 16px;color:var(--muted);word-break:break-word}
.error-card button{-webkit-app-region:no-drag;font:13px system-ui,sans-serif;padding:7px 14px;border-radius:7px;border:1px solid var(--line);background:var(--card);color:var(--text);cursor:default}
.error-card button:hover{background:var(--hover)}
</style>
</head>
<body>
<div class="bar">
  <button class="button" data-action="back" title="Back" aria-label="Back" disabled>
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3 5 8l5 5"/></svg>
  </button>
  <button class="button" data-action="forward" title="Forward" aria-label="Forward" disabled>
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 3 5 5-5 5"/></svg>
  </button>
  <button class="button" data-action="reload" title="Reload" aria-label="Reload">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8a5 5 0 1 1-1.5-3.5"/><path d="M13 2v3.5H9.5"/></svg>
  </button>
  <img class="favicon" id="favicon" alt="" hidden>
  <div class="identity">
    <span class="title" id="title">OpenBots</span>
    <span class="address" id="address"></span>
  </div>
  <button class="button" data-action="external" title="Open in External Browser" aria-label="Open in External Browser">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h4v4"/><path d="M13 3 7.5 8.5"/><path d="M12 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h2.5"/></svg>
  </button>
  <button class="button" data-action="close" title="Close" aria-label="Close">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="m4 4 8 8M12 4l-8 8"/></svg>
  </button>
</div>
<div id="progress"></div>
<section id="error">
  <div class="error-card">
    <h1>This page didn't load</h1>
    <p id="reason">The site could not be reached.</p>
    <button data-action="retry">Try again</button>
    <button data-action="external">Open in browser</button>
  </div>
</section>
<script>
(function () {
  var count = 0
  var title = document.getElementById("title")
  var address = document.getElementById("address")
  var favicon = document.getElementById("favicon")
  var reason = document.getElementById("reason")
  var back = document.querySelector('[data-action="back"]')
  var forward = document.querySelector('[data-action="forward"]')
  window.__openbots = {
    update: function (next) {
      document.documentElement.dataset.theme = next.dark ? "dark" : "light"
      document.body.classList.toggle("loading", !!next.loading)
      document.body.classList.toggle("error", !!next.error)
      title.textContent = next.title || next.url || "OpenBots"
      document.title = next.title || "OpenBots"
      address.textContent = next.url && next.url !== "about:blank" ? next.url : ""
      if (next.icon) { favicon.src = next.icon; favicon.hidden = false } else { favicon.hidden = true }
      reason.textContent = next.error || "The site could not be reached."
      back.disabled = !next.canGoBack
      forward.disabled = !next.canGoForward
    }
  }
  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-action]")
    if (!button || button.disabled) return
    // A data: document cannot navigate its fragment, so the toolbar reports through the console;
    // main listens only on this toolbar and validates the action before it does anything.
    console.log("openbots-popup:" + button.getAttribute("data-action") + ":" + (++count))
  })
})()
</script>
</body>
</html>`
}
