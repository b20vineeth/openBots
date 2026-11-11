import { app, BrowserWindow, clipboard, desktopCapturer, ipcMain, WebContentsView } from "electron"
import { createServer } from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"
import type { BridgeLayout } from "@openbots/gui-extensions/sdk/bridge"
import type { Embeds } from "@openbots/gui-extensions/sdk/main"
import type { Browser } from "@openbots/plugin-browser/rpc"
import { createBrowserPage } from "../../../../gui-extensions/src/browser/chromium"
import { createBrowserPopups } from "../../../../gui-extensions/src/browser/popup"
import { createEmbeds } from "../../../src/main/extension/embeds"
import type { Instance } from "../../../src/main/extension/lifecycle"

/**
 * The embedded browser's host side, driven without the app: the production embed manager places a
 * real Chromium page where the real chat card asks for it. Only the tool call that would normally
 * render the card is replaced. Tabs live in their own session's inventory, the way the browser pane
 * keeps them, so a lookup authorizes the same session and tab the pane would.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const fixture = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1")

  if (url.pathname === "/fixture") {
    const tab = url.searchParams.get("tab") ?? "unknown"
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>Harness fixture ${tab}</title></head>
        <body style="margin:0;font:16px system-ui;background:#1b3b6f;color:#f2f7ff;height:4000px;width:3000px">
          <main id="heading" style="padding:12px;font-size:28px">HARNESS FIXTURE ${tab}</main>
          <div style="padding:0 12px">
            <button id="hit" style="font:16px system-ui;padding:8px 16px" onclick="document.getElementById('out').textContent = 'clicked ' + (Number(document.getElementById('out').dataset.count || 0) + 1)">Press me</button>
            <p id="out" data-count="0">idle</p>
            <input id="field" placeholder="type here" style="font:16px system-ui;padding:8px" />
            <p id="typed">untyped</p>
            <form id="form" onsubmit="event.preventDefault(); document.getElementById('submitted').textContent = 'submitted:' + document.getElementById('name').value">
              <input id="name" name="name" placeholder="your name" style="font:16px system-ui;padding:8px" />
              <button id="send" type="submit" style="font:16px system-ui;padding:8px 16px">Send</button>
            </form>
            <p id="submitted">unsubmitted</p>
            <select id="choice" style="font:16px system-ui;padding:8px" onchange="document.getElementById('chosen').textContent = 'chosen:' + this.value">
              <option value="alpha">Alpha</option>
              <option value="beta">Beta</option>
              <option value="gamma">Gamma</option>
            </select>
            <p id="chosen">unchosen</p>
            <p id="selectable" style="user-select:text">selectable harness text</p>
            <a id="next" href="/next?tab=${encodeURIComponent(tab)}">Next page</a>
          </div>
          <script>
            document.getElementById("field").addEventListener("input", (event) => {
              document.getElementById("typed").textContent = "typed:" + event.target.value
            })
          </script>
        </body>
      </html>`)

    return
  }

  // A second document in the same tab's history, for back and forward.
  if (url.pathname === "/next") {
    const tab = url.searchParams.get("tab") ?? "unknown"
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>Second page ${tab}</title></head>
        <body style="margin:0;font:16px system-ui;background:#123f2c;color:#eafff2;padding:12px">
          <main id="heading" style="font-size:28px">SECOND PAGE ${tab}</main>
          <a id="back" href="/fixture?tab=${encodeURIComponent(tab)}">Back to fixture</a>
        </body>
      </html>`)

    return
  }

  // A server redirect, which the page's history must record as one visit.
  if (url.pathname === "/redirect") {
    response.writeHead(302, { location: `/next?tab=${encodeURIComponent(url.searchParams.get("tab") ?? "unknown")}` })
    response.end()

    return
  }

  // A local OIDC-shaped flow: the authorization response sets an HttpOnly SameSite cookie and redirects to the app.
  if (url.pathname === "/oidc/authorize") {
    response.writeHead(302, {
      location: "/oidc/callback",
      "set-cookie": "openbots_test_session=authenticated; HttpOnly; SameSite=Lax; Path=/",
    })
    response.end()

    return
  }

  if (url.pathname === "/oidc/callback") {
    const authenticated = request.headers.cookie?.includes("openbots_test_session=authenticated") ?? false
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html><title>${authenticated ? "OIDC authenticated" : "OIDC signed out"}</title>`)

    return
  }

  if (url.pathname === "/oidc/logout") {
    response.writeHead(302, {
      location: "/oidc/callback",
      "set-cookie": "openbots_test_session=; HttpOnly; SameSite=Lax; Max-Age=0; Path=/",
    })
    response.end()

    return
  }

  // A page that opens a window: the target is local when a test names one, so a real popup loads.
  if (url.pathname === "/popup") {
    const target = url.searchParams.get("target") ?? "https://example.invalid/elsewhere"
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>Popup fixture</title></head>
        <body style="margin:0;font:16px system-ui;padding:12px">
          <p id="result">idle</p>
          <script>
            const opened = window.open(${JSON.stringify(target)})
            document.getElementById("result").textContent = opened ? "opened" : "blocked"
          </script>
        </body>
      </html>`)

    return
  }

  if (url.pathname === "/popup-target" || url.pathname === "/popup-target-two") {
    const second = url.pathname.endsWith("two")
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>${second ? "Popup second page" : "Popup target"}</title></head>
        <body style="margin:0;font:16px system-ui;background:#0f172a;color:#e6edf7;padding:16px">
          <h1 id="heading">${second ? "POPUP SECOND PAGE" : "POPUP TARGET"}</h1>
          <a id="next" href="/popup-target-two">Second popup page</a>
        </body>
      </html>`)

    return
  }

  // A page that asks for more popups than one chat's budget allows.
  if (url.pathname === "/popup-many") {
    const count = Number(url.searchParams.get("count") ?? 8)
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>Popup chain</title></head>
        <body style="margin:0;font:16px system-ui;padding:12px">
          <p id="result">idle</p>
          <script>
            let opened = 0
            for (let index = 0; index < ${count}; index += 1)
              if (window.open("/popup-target?n=" + index)) opened += 1
            document.getElementById("result").textContent = opened + " opened of ${count}"
          </script>
        </body>
      </html>`)

    return
  }

  // A page that asks for a scheme the browser policy refuses.
  if (url.pathname === "/popup-scheme") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>Popup scheme</title></head>
        <body style="margin:0;font:16px system-ui;padding:12px">
          <p id="result">idle</p>
          <script>
            const opened = window.open("file:///C:/Windows/win.ini")
            document.getElementById("result").textContent = opened ? "opened" : "blocked"
          </script>
        </body>
      </html>`)

    return
  }

  // A small site for the acceptance scenarios: a home page with a search form, a results page whose
  // three links are real documents, and documents long enough to scroll.
  if (url.pathname === "/site") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>OpenBots Acceptance Site</title></head>
        <body style="margin:0;font:16px system-ui;background:#0f172a;color:#e6edf7;padding:16px">
          <h1 id="title" style="margin:0 0 16px;font-size:26px">OpenBots Acceptance Site</h1>
          <form id="search" action="/site/search" method="get" style="display:flex;gap:8px">
            <input id="q" name="q" placeholder="search the docs" style="font:16px system-ui;padding:8px;width:280px" />
            <button id="go" type="submit" style="font:16px system-ui;padding:8px 16px">Search</button>
          </form>
          <p><a id="docs" href="/site/docs/spring-boot/intro">Spring Boot documentation</a></p>
        </body>
      </html>`)

    return
  }

  if (url.pathname === "/site/search") {
    const query = url.searchParams.get("q") ?? ""
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>Results for ${query}</title></head>
        <body style="margin:0;font:16px system-ui;background:#0f172a;color:#e6edf7;padding:16px">
          <h1 id="title" style="font-size:24px;margin:0 0 12px">Search results</h1>
          <p id="query">query:${query}</p>
          <ol id="results">
            <li><a id="r1" href="/site/docs/spring-boot/intro">Spring Boot Reference Documentation</a></li>
            <li><a id="r2" href="/site/docs/spring-boot/install">Installing Spring Boot</a></li>
            <li><a id="r3" href="/site/docs/spring-boot/security">Spring Boot Security</a></li>
          </ol>
        </body>
      </html>`)

    return
  }

  // A document that takes its time, so a tab can be closed while it is still loading.
  if (url.pathname === "/site/slow") {
    setTimeout(() => {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
      response.end(`<!doctype html>
        <html><head><title>Slow page</title></head>
        <body style="margin:0;font:16px system-ui;padding:16px"><h1 id="title">Slow page</h1></body></html>`)
    }, 3_000)

    return
  }

  const document = url.pathname.match(/^\/site\/docs\/spring-boot\/(intro|install|security)$/u)

  if (document) {
    const pages = {
      intro: {
        title: "Spring Boot Reference Documentation",
        body: `<h1 id="title">Spring Boot Reference Documentation</h1>
          <p id="lead">Spring Boot makes it easy to create stand-alone, production-grade Spring based applications.</p>
          <p><a id="next" href="/site/docs/spring-boot/install">Next: Installing Spring Boot</a></p>`,
      },
      install: {
        title: "Installing Spring Boot",
        body: `<h1 id="title">Installing Spring Boot</h1>
          <p id="lead">Install Spring Boot with the build tool you already use.</p>
          <ol id="steps">
            <li id="step-1">Install a Java Development Kit.</li>
            <li id="step-2">Add the Spring Boot starter dependency.</li>
            <li id="step-3">Run the application with the Maven or Gradle plugin.</li>
          </ol>
          <div style="height:2200px">long documentation body for scrolling</div>
          <p id="bottom">End of the installation section.</p>`,
      },
      security: {
        title: "Spring Boot Security",
        body: `<h1 id="title">Spring Boot Security</h1>
          <p id="lead">Spring Security integrates with Spring Boot through auto-configuration.</p>`,
      },
    } as const
    const page = pages[document[1] as keyof typeof pages]
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>${page.title}</title></head>
        <body style="margin:0;font:16px system-ui;background:#0f172a;color:#e6edf7;padding:16px">
          <nav id="nav" style="display:flex;gap:12px;margin:0 0 16px">
            <a id="nav-intro" href="/site/docs/spring-boot/intro">Reference</a>
            <a id="nav-install" href="/site/docs/spring-boot/install">Installing</a>
            <a id="nav-security" href="/site/docs/spring-boot/security">Security</a>
          </nav>
          ${page.body}
        </body>
      </html>`)

    return
  }

  // A fixed-width page, the kind the automatic fit exists for: it fits a wide panel and overflows a narrow one.
  if (url.pathname === "/fixed") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>Fixed width fixture</title></head>
        <body style="margin:0;font:16px system-ui;background:#221a33;color:#efe9ff">
          <div id="column" style="width:900px;box-sizing:border-box;padding:12px">
            <main id="heading" style="font-size:28px">FIXED WIDTH PAGE</main>
            <p id="wide">A column that needs 900 CSS px.</p>
            <a id="next" href="/fixed-next">Next fixed page</a>
          </div>
        </body>
      </html>`)

    return
  }

  if (url.pathname === "/fixed-next") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>Second fixed page</title></head>
        <body style="margin:0;font:16px system-ui;background:#123f2c;color:#eafff2">
          <div style="width:900px;padding:12px"><main id="heading">SECOND FIXED PAGE</main></div>
        </body>
      </html>`)

    return
  }

  response.writeHead(404).end()
})

const embeds = createEmbeds()
// SAFETY: the embed manager only stores the owner and compares it by identity in releaseOwner.
const harness = { id: "harness", contribute: () => () => {} } as unknown as Instance
// SAFETY: a page asks the extension SDK only for `create`; the desktop manager takes its owner as the first argument.
const pageEmbeds = {
  create: (view: WebContentsView, win: BrowserWindow) => embeds.create(harness, view, win),
} as Embeds

type Tab = { readonly embed: string; readonly view: WebContentsView; dispose: () => void }
type Session = { readonly tabs: Map<string, Tab>; focused?: string }

const sessions = new Map<string, Session>()
const layouts = new Map<string, BridgeLayout | undefined>()
/** Pages made by the production browser page, for its zoom and automatic fit. */
const zoomPages = new Map<string, ReturnType<typeof createBrowserPage>>()
/** The zoom the user last chose per website, the way the pane's own store keeps it. */
const zoomChoices = new Map<string, number>()
/** Pages made with the production popup manager, so the harness exercises real popup windows. */
const popupPanels = new Map<string, ReturnType<typeof createBrowserPopups>>()
let zoomRefs = 0
/** Keys that move focus or the caret rather than producing text. */
const navigationKeys = new Set(["Tab", "Escape", "Backspace", "Delete", "Up", "Down", "Left", "Right", "Home", "End"])

let window: BrowserWindow | undefined
let port = 0

async function start() {
  await new Promise<void>((resolve) => fixture.listen(0, "127.0.0.1", resolve))
  const address = fixture.address()
  port = typeof address === "object" && address ? address.port : 0

  window = new BrowserWindow({
    width: 1000,
    height: 760,
    show: true,
    webPreferences: {
      preload: path.join(here, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  await window.loadFile(path.join(here, "../renderer/index.html"))

  ipcMain.handle("harness:fixture", () => `http://127.0.0.1:${port}/fixture`)
  // A tab is created inside its session, like `browser.tabs.open` does in the pane.
  ipcMain.handle("harness:open", async (_event, sessionID: string, tabID: string) => {
    if (!window) throw new Error("harness window is gone")

    const pane = session(sessionID)
    const existing = pane.tabs.get(tabID)
    if (existing) return { tabID, embed: existing.embed }

    const view = new WebContentsView({
      webPreferences: {
        partition: `harness-${sessionID}-${tabID}`,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    // The pane keeps a page's new-window requests inside the embedded browser, so the harness does too.
    view.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
    // A hidden page keeps a desktop-sized viewport until the card lays it out.
    view.setBounds({ x: 0, y: 0, width: 1000, height: 700 })
    await view.webContents.loadURL(`http://127.0.0.1:${port}/fixture?tab=${encodeURIComponent(tabID)}`)

    const embed = embeds.create(harness, view, window)
    pane.tabs.set(tabID, { embed: embed.id, view, dispose: () => embed.dispose() })
    pane.focused = tabID
    // The extension does this when the page has a document; the embed stays hidden until then.
    embed.show(true)

    return { tabID, embed: embed.id }
  })
  // Mirrors the pane's authorization: only this session's own tabs answer, and no tab means the
  // one it focused. Everything else fails the way `browser.pane.unavailable` does.
  ipcMain.handle("harness:lookup", (_event, sessionID: string, tabID?: string) => {
      const owner = sessions.get(sessionID)
    const target = tabID ?? owner?.focused

    if (!owner || !target || !owner.tabs.has(target)) throw new Error("browser.pane.unavailable")

    return { tabID: target, embed: owner.tabs.get(target)!.embed }
  })
  ipcMain.handle("harness:focus", (_event, sessionID: string, tabID: string) => {
    const owner = sessions.get(sessionID)
    if (!owner?.tabs.has(tabID)) throw new Error("browser.pane.unavailable")
    owner.focused = tabID
  })
  ipcMain.handle("harness:close", (_event, sessionID: string, tabID: string) => {
    const owner = sessions.get(sessionID)
    const tab = owner?.tabs.get(tabID)
    if (!owner || !tab) return

    owner.tabs.delete(tabID)
    if (owner.focused === tabID) owner.focused = owner.tabs.keys().next().value
    tab.dispose()
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close()
  })
  ipcMain.handle("harness:embed", (_event, id: string, layout: BridgeLayout) => {
    if (!window) return
    layouts.set(id, layout)
    embeds.layout(window.id, id, layout)
  })
  ipcMain.handle("harness:release", (_event, id: string) => {
    if (!window) return
    layouts.delete(id)
    embeds.release(window.id, id)
  })
  ipcMain.handle("harness:state", (_event, id: string) => {
    const view = find(id)?.view
    if (!view || view.webContents.isDestroyed()) return undefined

    const layout = layouts.get(id)
    const zoom = window?.webContents.getZoomFactor() ?? 1

    return {
      bounds: layout?.bounds
        ? {
            x: Math.round(layout.bounds.x * zoom),
            y: Math.round(layout.bounds.y * zoom),
            width: Math.round(layout.bounds.width * zoom),
            height: Math.round(layout.bounds.height * zoom),
          }
        : view.getBounds(),
      clip: layout?.clip,
      visible: view.getVisible(),
      url: view.webContents.getURL(),
      title: view.webContents.getTitle(),
    }
  })
  ipcMain.handle("harness:text", async (_event, id: string) => {
    const view = find(id)?.view
    if (!view || view.webContents.isDestroyed()) return undefined

    return (await view.webContents.executeJavaScript("document.body.innerText")) as string
  })
  ipcMain.handle("harness:capture", async (_event, id: string) => {
    const view = find(id)?.view
    if (!view) return undefined

    const image = await view.webContents.capturePage()

    return image.isEmpty() ? undefined : image.toPNG().toString("base64")
  })
  // The window as the user sees it, with the native pages composited over their cards.
  ipcMain.handle("harness:window-shot", async () => {
    if (!window) return undefined
    const [width = 0, height = 0] = window.getContentSize()
    const sources = await desktopCapturer.getSources({
      types: ["window"],
      thumbnailSize: { width, height },
      fetchWindowIcons: false,
    })
    // Match this window only: any other Electron app on the machine is a different source.
    const source = sources.find((item) => item.id === window!.getMediaSourceId())
    const image = source?.thumbnail

    return image && !image.isEmpty() ? image.toPNG().toString("base64") : undefined
  })
  ipcMain.handle("harness:resize", (_event, width: number, height: number) => {
    window?.setContentSize(width, height)
  })
  ipcMain.handle("harness:zoom", (_event, factor: number) => {
    window?.webContents.setZoomFactor(factor)
  })
  // A page built by the production browser page: its own zoom, its own fit, and the user's choices kept.
  ipcMain.handle("harness:zoom-page", async (_event, width: number, url?: string) => {
    if (!window) throw new Error("harness window is gone")
    // SAFETY: the page only uses its tab ID as an identifier; the pane's schema owns its shape.
    const id = `tab_${crypto.randomUUID()}` as Browser.TabID
    const page = createBrowserPage(window, {
      id,
      partition: `harness-zoom-${crypto.randomUUID()}`,
      network: null,
      restore: {
        id,
        url: url ?? `http://127.0.0.1:${port}/fixed`,
        title: "",
        loading: false,
        canGoBack: false,
        canGoForward: false,
        generation: 0,
      },
      publish: () => {},
      fail: () => {},
      popup: () => {
        throw new Error("the zoom harness opens no windows")
      },
      shared: { ref: () => `ref-${++zoomRefs}` },
      embeds: pageEmbeds,
      manualZoom: {
        get: (site) => zoomChoices.get(site),
        set: (site, zoom) => void zoomChoices.set(site, zoom),
        remove: (site) => void zoomChoices.delete(site),
      },
    })

    zoomPages.set(page.embed, page)
    embeds.layout(window.id, page.embed, {
      visible: true,
      bounds: { x: 0, y: 0, width, height: 600 },
      presenter: "harness",
    })
    await page.ready

    return page.embed
  })
  ipcMain.handle("harness:zoom-at", (_event, id: string, width: number) => {
    if (!window) return
    embeds.layout(window.id, id, { visible: true, bounds: { x: 0, y: 0, width, height: 600 }, presenter: "harness" })
  })
  ipcMain.handle("harness:zoom-of", (_event, id: string) => {
    const page = zoomPages.get(id)

    if (!page) return undefined

    return { zoom: page.contents.getZoomFactor(), url: page.contents.getURL(), auto: page.automatic() }
  })
  ipcMain.handle("harness:zoom-do", async (_event, id: string, action: string) => {
    const page = zoomPages.get(id)

    if (!page) throw new Error("no zoom page named")
    if (action === "auto") return { zoom: await page.autofit(), auto: page.automatic() }

    return { zoom: page.zoom(action as "in" | "out" | "reset"), auto: page.automatic() }
  })
  ipcMain.handle("harness:zoom-choices", () => Object.fromEntries(zoomChoices))
  // An opener page made by the production browser page, with the production popup manager.
  ipcMain.handle("harness:popup-open", async (_event, url: string) => {
    if (!window) throw new Error("harness window is gone")
    const win = window
    const partition = `harness-popup-${crypto.randomUUID()}`
    const popups = createBrowserPopups({
      partition,
      network: () => null,
      fileRoots: () => [],
      shared: { ref: () => `popup-ref-${++zoomRefs}` },
      focusParent: () => win.webContents.focus(),
    })
    const id = `tab_${crypto.randomUUID()}` as Browser.TabID
    let page: ReturnType<typeof createBrowserPage>
    page = createBrowserPage(win, {
      id,
      partition,
      network: null,
      publish: () => {},
      fail: () => {},
      popup: (options, background) =>
        popups.open(id, { window: win, contents: page.contents }, options, background),
      allowWindow: () => popups.count() < 4,
      shared: { ref: () => `popup-page-ref-${++zoomRefs}` },
      embeds: pageEmbeds,
    })
    popupPanels.set(page.embed, popups)
    zoomPages.set(page.embed, page)
    embeds.layout(win.id, page.embed, {
      visible: true,
      bounds: { x: 0, y: 0, width: 900, height: 560 },
      presenter: "harness",
    })
    await page.ready
    await page.contents.loadURL(`http://127.0.0.1:${port}${url}`)

    return page.embed
  })
  ipcMain.handle("harness:popup-info", async () => {
    const mainID = window?.id
    const windows = BrowserWindow.getAllWindows().filter((candidate) => candidate.id !== mainID)

    return Promise.all(
      windows.map(async (candidate) => {
        const view = candidate.contentView.children.find(
          (child): child is WebContentsView => child instanceof WebContentsView,
        )
        const toolbar = await candidate.webContents.executeJavaScript(
          `({
            title: document.getElementById("title")?.textContent ?? "",
            address: document.getElementById("address")?.textContent ?? "",
            error: document.body.classList.contains("error"),
            loading: document.body.classList.contains("loading"),
            canGoBack: !document.querySelector('[data-action="back"]')?.disabled,
            canGoForward: !document.querySelector('[data-action="forward"]')?.disabled,
          })`,
        )

        return {
          id: candidate.id,
          title: candidate.getTitle(),
          visible: candidate.isVisible(),
          url: view?.webContents.getURL() ?? "",
          toolbar,
        }
      }),
    )
  })
  ipcMain.handle("harness:popup-act", async (_event, action: string) => {
    const mainID = window?.id

    for (const candidate of BrowserWindow.getAllWindows()) {
      if (candidate.id === mainID) continue
      await candidate.webContents.executeJavaScript(
        `document.querySelector('[data-action="${action}"]')?.click()`,
      )
    }
  })
  ipcMain.handle("harness:popup-navigate", async (_event, url: string) => {
    const mainID = window?.id
    const popup = BrowserWindow.getAllWindows().find((candidate) => candidate.id !== mainID)
    const view = popup?.contentView.children.find(
      (child): child is WebContentsView => child instanceof WebContentsView,
    )

    await view?.webContents.loadURL(url)
  })
  ipcMain.handle("harness:popup-shot", async () => {
    const mainID = window?.id
    const popup = BrowserWindow.getAllWindows().find((candidate) => candidate.id !== mainID)

    return popup ? (await popup.capturePage()).toPNG().toString("base64") : undefined
  })
  ipcMain.handle("harness:popup-page-shot", async () => {
    const mainID = window?.id
    const popup = BrowserWindow.getAllWindows().find((candidate) => candidate.id !== mainID)
    const view = popup?.contentView.children.find(
      (child): child is WebContentsView => child instanceof WebContentsView,
    )

    return view ? (await view.webContents.capturePage()).toPNG().toString("base64") : undefined
  })
  ipcMain.handle("harness:popup-close-all", async () => {
    for (const [embed, popups] of popupPanels) {
      popups.dispose()
      await zoomPages.get(embed)?.dispose().catch(() => undefined)
      zoomPages.delete(embed)
    }

    popupPanels.clear()
  })
  ipcMain.handle("harness:view-eval", async (_event, id: string, script: string) => {
    const view = find(id)?.view

    return view ? view.webContents.executeJavaScript(script) : undefined
  })
  // The same input path a user's mouse and keyboard take into the page.
  ipcMain.handle("harness:click", async (_event, id: string, x: number, y: number) => {
    const view = find(id)?.view
    if (!view) return
    const contents = view.webContents
    const point = { x, y }
    contents.focus()
    contents.sendInputEvent({ type: "mouseDown", ...point, button: "left", clickCount: 1 })
    contents.sendInputEvent({ type: "mouseUp", ...point, button: "left", clickCount: 1 })
  })
  ipcMain.handle("harness:type", async (_event, id: string, text: string) => {
    const view = find(id)?.view
    if (!view) return
    for (const character of text) view.webContents.sendInputEvent({ type: "char", keyCode: character })
  })
  // Named keys and chords, through the same input path a keyboard takes into the page.
  ipcMain.handle("harness:key", async (_event, id: string, keyCode: string, modifiers: string[] = []) => {
    const contents = find(id)?.view.webContents
    if (!contents || contents.isDestroyed()) return
    contents.sendInputEvent({ type: "keyDown", keyCode, modifiers })
    // A keyboard sends the text its key produces, which is what submits a form on Enter.
    if (modifiers.length === 0 && !navigationKeys.has(keyCode)) contents.sendInputEvent({ type: "char", keyCode })
    contents.sendInputEvent({ type: "keyUp", keyCode, modifiers })
  })
  // Wheel input at a point in the page, the way a mouse or trackpad delivers it.
  ipcMain.handle("harness:wheel", async (_event, id: string, deltaX: number, deltaY: number, x: number, y: number) => {
    const contents = find(id)?.view.webContents
    if (!contents || contents.isDestroyed()) return
    contents.sendInputEvent({ type: "mouseWheel", x, y, deltaX, deltaY, canScroll: true })
  })
  ipcMain.handle("harness:clipboard", () => clipboard.readText())
  // The card's own back/forward/reload, resolving the page the way the pane does for a session.
  ipcMain.handle("harness:history", async (_event, sessionID: string, tabID: string | undefined, action: string) => {
    const owner = sessions.get(sessionID)
    const target = tabID ?? owner?.focused
    const tab = target ? owner?.tabs.get(target) : undefined

    if (!owner || !target || !tab) throw new Error("browser.pane.unavailable")
    const contents = tab.view.webContents

    if (action === "back" && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack()
    if (action === "forward" && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward()
    if (action === "reload") contents.reload()

    return {
      tabID: target,
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      url: contents.getURL(),
    }
  })
  // A page navigation from the card, used for redirects and popup attempts.
  ipcMain.handle("harness:navigate", async (_event, id: string, url: string) => {
    const contents = find(id)?.view.webContents
    if (!contents || contents.isDestroyed()) return
    await contents.loadURL(url)
  })
  ipcMain.handle("harness:views", () => [...sessions.values()].flatMap((item) => [...item.tabs.values()].map((tab) => tab.embed)))
}

function session(sessionID: string) {
  const existing = sessions.get(sessionID)
  if (existing) return existing

  const created: Session = { tabs: new Map() }
  sessions.set(sessionID, created)

  return created
}

function find(id: string) {
  for (const item of sessions.values()) for (const tab of item.tabs.values()) if (tab.embed === id) return tab
  // A page the production browser page built is not in a session's inventory; it is found by its embed.
  const zoomed = zoomPages.get(id)

  return zoomed ? { embed: id, view: zoomed.view, dispose: () => undefined } : undefined
}

app.whenReady().then(start)

app.on("window-all-closed", () => {
  sessions.forEach((item) => item.tabs.forEach((tab) => tab.dispose()))
  sessions.clear()
  app.quit()
})
