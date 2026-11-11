import { Browser } from "@openbots/plugin-browser/rpc"
import { BrowserWindow, nativeTheme, screen, shell, WebContentsView, type WebContents } from "electron"
import type { Embed } from "../sdk/main"
import { createBrowserPage, type BrowserPage, type Shared } from "./chromium"
import type { BrowserNetwork } from "./network"
import { destinationOrigin } from "./policy"
import { POPUP_TOOLBAR_HEIGHT, popupAction, popupPosition, popupSize, popupToolbarHTML } from "./popup-window"

/**
 * The most popups one chat's browser keeps open at once.
 *
 * A popup owns its own renderer, so a page that calls window.open in a loop would otherwise grow the
 * app without limit. The budget is deliberately below the tab budget: popups are short-lived login and
 * verification windows, not a second tab strip.
 */
const MAX_POPUPS = 4

type Opener = {
  readonly window: BrowserWindow
  readonly contents: WebContents
}

type Popup = {
  readonly window: BrowserWindow
  readonly page: BrowserPage
  /** The page that opened this popup; a nested popup names the popup that opened it. */
  readonly openerID: Browser.TabID
  readonly opener: Opener
  /** The popup that opened this one, so closing a chain closes its descendants. */
  readonly owner?: Popup
  closing: boolean
}

export type BrowserPopups = ReturnType<typeof createBrowserPopups>

/**
 * Popups for one browser pane. Every popup reuses the pane's partition, network, page implementation,
 * and policies; this only adds the window, its toolbar, and ownership.
 */
export function createBrowserPopups(input: {
  readonly partition: string
  readonly network: () => BrowserNetwork | null
  readonly fileRoots: () => ReadonlyArray<string>
  readonly shared: Shared
  /** Puts keyboard focus back in the app once a popup that outlived its opener closes. */
  readonly focusParent: () => void
}) {
  const popups = new Set<Popup>()
  let disposed = false

  function open(
    openerID: Browser.TabID,
    opener: Opener,
    request: Electron.BrowserWindowConstructorOptions | undefined,
    background: boolean,
    owner?: Popup,
  ): WebContents {
    if (disposed) throw new Error("Browser window is no longer available.")
    if (popups.size >= MAX_POPUPS) throw new Error("Too many popup windows are open for this chat.")

    // Electron hands createWindow the WebContents it already made for the popup. Adopting that
    // exact target is required: returning a different WebContents makes Electron exit.
    const target = (request as (Electron.BrowserWindowConstructorOptions & { webContents?: WebContents }) | undefined)
      ?.webContents

    if (!target) throw new Error("This window request cannot open as a popup.")
    const pageView = new WebContentsView({ webContents: target })
    const area = screen.getDisplayMatching(opener.window.getBounds()).workArea
    const size = popupSize(request, area)
    const window = new BrowserWindow({
      width: size.width,
      height: size.height,
      ...popupPosition(size, area),
      minWidth: Math.min(420, area.width),
      minHeight: Math.min(320, area.height),
      show: false,
      autoHideMenuBar: true,
      backgroundColor: "#1c1c20",
      title: "OpenBots",
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        webviewTag: false,
        devTools: false,
        spellcheck: false,
      },
    })
    window.setMenu(null)

    let icon: string | undefined
    let error: string | undefined
    let ready = false
    let view: WebContentsView | undefined
    // The page publishes while it is being constructed, before the local is assigned; the holder lets
    // those early events fall away instead of reaching an uninitialized page.
    const pageRef: { page?: BrowserPage } = {}
    const popupRef: { popup?: Popup } = {}

    const layout = () => {
      if (window.isDestroyed() || !view) return
      const { width, height } = window.getContentBounds()

      view.setBounds({
        x: 0,
        y: POPUP_TOOLBAR_HEIGHT,
        width: Math.max(0, width),
        height: Math.max(0, height - POPUP_TOOLBAR_HEIGHT),
      })
    }

    const update = () => {
      const page = pageRef.page

      if (!page || window.isDestroyed() || window.webContents.isDestroyed() || !ready) return
      const tab = page.state()
      const state = {
        title: tab.title || "OpenBots",
        url: tab.url,
        icon,
        loading: tab.loading,
        canGoBack: tab.canGoBack,
        canGoForward: tab.canGoForward,
        error,
        dark: nativeTheme.shouldUseDarkColors,
      }

      void window.webContents
        .executeJavaScript(`window.__openbots && window.__openbots.update(${JSON.stringify(state)})`)
        .catch(() => undefined)
    }

    const showError = (reason: string) => {
      error = reason
      update()
    }

    const closeWindow = () => {
      if (window.isDestroyed()) return
      window.close()
    }

    const external = () => {
      const url = page.contents.getURL()

      if (!destinationOrigin(url)) return
      void shell.openExternal(url).catch(() => showError("The external browser could not open this page."))
    }

    const act = (action: string) => {
      if (action === "close") return closeWindow()
      if (action === "external") return external()
      if (action === "reload" || action === "retry") {
        error = undefined
        update()
        page.contents.reload()

        return
      }

      if (action === "back" && page.contents.navigationHistory.canGoBack()) page.contents.navigationHistory.goBack()
      if (action === "forward" && page.contents.navigationHistory.canGoForward())
        page.contents.navigationHistory.goForward()
      update()
    }

    const page = createBrowserPage(window, {
      id: Browser.TabID.make(`tab_${crypto.randomUUID()}`),
      partition: input.partition,
      network: input.network(),
      initialize: false,
      view: pageView,
      fail: () => showError("The browser process stopped. Try reloading the page."),
      popup: (options, isBackground) => {
        const page = pageRef.page

        if (!page) throw new Error("The popup page is not ready; no window was opened.")

        return open(page.state().id, { window, contents: page.contents }, options, isBackground, popupRef.popup)
      },
      allowWindow: () => !disposed && popups.size < MAX_POPUPS,
      fileRoots: input.fileRoots,
      shared: input.shared,
      embeds: {
        create(pageView) {
          view = pageView
          window.contentView.addChildView(pageView)
          pageView.setVisible(false)
          layout()
          const id = crypto.randomUUID()

          return {
            id,
            show(visible) {
              if (!window.isDestroyed() && !pageView.webContents.isDestroyed()) pageView.setVisible(visible)
            },
            on: () => () => undefined,
            capture: async () => undefined,
            dispose() {
              if (!window.isDestroyed()) window.contentView.removeChildView(pageView)
            },
          } satisfies Embed
        },
      },
      publish: update,
      detail: (value) => {
        icon = value.icon ?? icon
        update()
      },
    })

    pageRef.page = page
    const popup: Popup = { window, page, openerID, opener, owner, closing: false }
    popupRef.popup = popup
    popups.add(popup)

    const shortcut = (contents: WebContents) =>
      contents.on("before-input-event", (event, key) => {
        if (key.type !== "keyDown") return
        const mod = process.platform === "darwin" ? key.meta : key.control

        if (mod && key.key.toLowerCase() === "w") {
          event.preventDefault()
          closeWindow()

          return
        }

        if (mod && key.key.toLowerCase() === "r") {
          event.preventDefault()
          act("reload")

          return
        }

        if (mod && key.shift && key.key.toLowerCase() === "o") {
          event.preventDefault()
          external()

          return
        }

        if (key.alt && key.key === "ArrowLeft") {
          event.preventDefault()
          act("back")

          return
        }

        if (key.alt && key.key === "ArrowRight") {
          event.preventDefault()
          act("forward")
        }
      })

    shortcut(window.webContents)
    shortcut(page.contents)

    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
    window.webContents.on("will-navigate", (event) => event.preventDefault())
    window.webContents.on("will-redirect", (event) => event.preventDefault())
    window.webContents.on("console-message", (event) => {
      if (!event.message.startsWith("openbots-popup:")) return
      const action = popupAction(`#${event.message.split(":")[1]}-1`)

      if (action) act(action)
    })

    page.contents.on("did-start-loading", update)
    page.contents.on("did-stop-loading", update)
    page.contents.on("did-navigate", update)
    page.contents.on("did-navigate-in-page", update)
    page.contents.on("page-title-updated", update)
    page.contents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
      // -3 is an aborted load, which a redirect or a superseded navigation causes.
      if (!isMainFrame || code === -3) return
      showError(description || `The page at ${url} could not be loaded.`)
    })
    page.contents.on("did-start-navigation", (_event, _url, _inPlace, isMainFrame) => {
      if (!isMainFrame) return
      error = undefined
      update()
    })

    window.on("resize", layout)
    const themeUpdated = () => update()
    nativeTheme.on("updated", themeUpdated)
    window.on("closed", () => {
      nativeTheme.off("updated", themeUpdated)
      // A popup the user closed takes its own popups with it.
      popups.forEach((candidate) => {
        if (candidate.owner === popup) closeTree(candidate)
      })
      popups.delete(popup)
      void page.dispose().catch(() => undefined)

      if (disposed) return
      // A popup's opener may itself be a popup that the user already closed.
      if (owner && !owner.window.isDestroyed()) {
        owner.window.focus()
        if (!owner.page.contents.isDestroyed()) owner.page.contents.focus()

        return
      }

      if (!opener.window.isDestroyed()) {
        opener.window.focus()
        if (!opener.contents.isDestroyed()) opener.contents.focus()

        return
      }

      input.focusParent()
    })

    void window
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(popupToolbarHTML())}`)
      .catch(() => undefined)
      .then(() => {
        ready = true
        update()

        if (window.isDestroyed()) return
        if (background) {
          window.showInactive()

          return
        }

        window.show()
        window.focus()
        if (!page.contents.isDestroyed()) page.contents.focus()
      })

    return page.contents
  }

  function closeTree(popup: Popup) {
    if (popup.closing) return
    popup.closing = true
    popups.forEach((candidate) => {
      if (candidate.owner === popup) closeTree(candidate)
    })

    if (popup.window.isDestroyed()) return
    popup.window.destroy()
  }

  return {
    open(
      openerID: Browser.TabID,
      opener: Opener,
      request: Electron.BrowserWindowConstructorOptions | undefined,
      background: boolean,
    ) {
      return open(openerID, opener, request, background)
    },
    /** Closes the popups a page opened, which is what closing its tab means. */
    closeOwnedBy(openerID: Browser.TabID) {
      popups.forEach((popup) => {
        if (popup.openerID === openerID) closeTree(popup)
      })
    },
    count: () => popups.size,
    /** Closes every popup but keeps the pane able to open new ones. */
    closeAll() {
      popups.forEach((popup) => closeTree(popup))
    },
    /** The pane is going away: every popup goes with it, without restoring focus. */
    dispose() {
      disposed = true
      popups.forEach((popup) => closeTree(popup))
    },
  }
}
