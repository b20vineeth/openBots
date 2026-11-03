import { createEffect, createMemo, createSignal, on, onCleanup, Show, type JSX } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Loader } from "@openbots/ui/loader"
import { TextShimmer } from "@openbots/ui/text-shimmer"
import { useI18n } from "@openbots/ui/context/i18n"
import { createResizeObserver } from "@solid-primitives/resize-observer"

import { claimPresenter, movePresenter, presenterCount, presenterToken, releasePresenter } from "./browser-presenters"
import { browserTabID } from "./browser-operations"
import type { BrowserEmbedLayout, BrowserHistoryAction, BrowserOwnership, BrowserPage, BrowserZoomAction } from "../context/data"

export type { BrowserOwnership }

export type BrowserBridgeLayout = BrowserEmbedLayout

export interface BrowserBridge {
  /** Absent until the host can place a native page over the card's viewport. */
  embed?(id: string, layout?: BrowserBridgeLayout): void
  /** Gives the box back to the extension pane when the card stops presenting. */
  release?(id: string): void
  /** The page of a tab this session owns; rejects when the host does not authorize the lookup. */
  resolveEmbed?(sessionID: string, tabID?: string): Promise<BrowserPage | undefined>
  capture?(id: string): Promise<Uint8Array | undefined>
  /** Resolves false when the backend keeps the owner it already had, or could not hand the page over. */
  transitionOwnership?(sessionID: string, to: BrowserOwnership, tabID?: string): Promise<boolean> | boolean
  /** Moves the page through its history for the user; rejects when the host will not authorize it. */
  history?(
    sessionID: string,
    tabID: string | undefined,
    action: BrowserHistoryAction,
  ): Promise<{ url?: string; canGoBack: boolean; canGoForward: boolean } | undefined>
  /** Zooms the page for the user, or hands it back to the automatic fit. */
  zoom?(
    sessionID: string,
    tabID: string | undefined,
    action: BrowserZoomAction,
  ): Promise<{ zoom: number; auto: boolean } | undefined>
}

export interface EmbeddedBrowserProps {
  url?: string
  loading?: boolean
  error?: string
  embedID?: string
  bridge?: BrowserBridge
  defaultExpanded?: boolean
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
  onClose?: () => void
  onDismiss?: () => void
  sessionID?: string
  tabID?: string
  /** The action this card performed, shown when a newer card holds the live page. */
  label?: string
  ownership?: BrowserOwnership
  onOwnershipChange?: (state: BrowserOwnership) => void
  class?: string
  children?: JSX.Element
}

/**
 * Embedded Chromium Browser component directly rendered inside a chat message card.
 * Provides a compact header with read-only URL, loading state indicator,
 * expand/collapse toggle, close button, and a native Electron WebContentsView viewport
 * with automatic bounds synchronization and clipping occlusion management.
 */
export function EmbeddedBrowser(props: EmbeddedBrowserProps) {
  const i18n = useI18n()

  const [internalExpanded, setInternalExpanded] = createSignal(props.defaultExpanded ?? false)
  const isExpanded = () => props.expanded ?? internalExpanded()

  const [ownership, setOwnership] = createSignal<BrowserOwnership>(props.ownership ?? "AI_CONTROL")
  const isUserControl = () => ownership() === "USER_CONTROL"
  // A handoff is not the user's until the backend says so, and a refused one must say why.
  const [handoff, setHandoff] = createSignal<{ state: "idle" | "waiting"; error?: string }>({ state: "idle" })
  // Where the user's own navigation left the page; the tool's URL until then.
  const [liveURL, setLiveURL] = createSignal<string | undefined>()
  const [canGoBack, setCanGoBack] = createSignal<boolean | undefined>()
  const [canGoForward, setCanGoForward] = createSignal<boolean | undefined>()
  const [moving, setMoving] = createSignal(false)
  const [zoomFailed, setZoomFailed] = createSignal(false)

  createEffect(() => {
    if (props.ownership && props.ownership !== ownership()) {
      setOwnership(props.ownership)
    }
  })

  // The card must not claim an owner the backend refused: a takeover the browser does not
  // acknowledge would leave the agent's tools rejected while the header says the user has control.
  const applyOwnership = (state: BrowserOwnership) => {
    setOwnership(state)
    props.onOwnershipChange?.(state)
  }

  const transition = (state: BrowserOwnership) => {
    const sessionID = props.sessionID
    const acknowledge = props.bridge?.transitionOwnership

    if (!sessionID || !acknowledge) return applyOwnership(state)
    if (handoff().state === "waiting") return
    setHandoff({ state: "waiting" })
    // This card's page changes hands, not the chat's other pages.
    void Promise.resolve(acknowledge(sessionID, state, tabID()))
      .then((accepted) => {
        // The backend owns the answer: it can keep the owner it already had, or fail outright.
        if (!accepted) return setHandoff({ state: "idle", error: i18n.t("ui.tool.browser.handoffRefused") })
        setHandoff({ state: "idle" })
        applyOwnership(state)
      })
      .catch(() =>
        setHandoff({ state: "idle", error: i18n.t("ui.tool.browser.handoffFailed") }),
      )
  }

  // What the header reports: the backend's answer, the wait for one, or why the answer never came.
  const controlState = createMemo(() => {
    if (handoff().state === "waiting") return "TRANSITIONING"
    if (handoff().error) return "ERROR"

    return ownership()
  })

  // The header states the confirmed owner, never the one this card is asking for.
  const controlLabel = createMemo(() => {
    if (handoff().state === "waiting") return i18n.t("ui.tool.browser.transferringControl")

    return i18n.t(isUserControl() ? "ui.tool.browser.userControl" : "ui.tool.browser.aiControl")
  })

  const handleTakeControl = () => transition("USER_CONTROL")

  const handleReturnControl = () => transition("AI_CONTROL")

  // The user's own back/forward/reload, authorized by the host for the tab this card shows.
  const move = (action: BrowserHistoryAction) => {
    const sessionID = props.sessionID
    const history = props.bridge?.history

    if (!sessionID || !history || moving()) return
    setMoving(true)
    void history(sessionID, tabID(), action)
      .then((page) => {
        if (!page) return
        setLiveURL(page.url)
        setCanGoBack(page.canGoBack)
        setCanGoForward(page.canGoForward)
      })
      .catch(() => setHandoff({ state: "idle", error: i18n.t("ui.tool.browser.navigationFailed") }))
      .finally(() => setMoving(false))
  }

  // The page's scale in the panel. The host authorizes the tab for this session before it moves it.
  const zoomPage = (action: BrowserZoomAction) => {
    const sessionID = props.sessionID
    const zoom = props.bridge?.zoom

    if (!sessionID || !zoom) return
    setZoomFailed(false)
    void zoom(sessionID, tabID(), action).catch(() => setZoomFailed(true))
  }

  const toggleExpand = () => {
    const next = !isExpanded()
    setInternalExpanded(next)
    props.onExpandedChange?.(next)
  }

  const handleClose = () => {
    hideNative()
    props.onClose?.()
    props.onDismiss?.()
  }

  const hasClose = () => typeof props.onClose === "function" || typeof props.onDismiss === "function"

  // The user's own navigation moves the page; the tool's URL describes it until then.
  const url = createMemo(() => {
    const raw = (liveURL() ?? props.url)?.trim()
    return raw && raw.length > 0 ? raw : "about:blank"
  })

  // A page the tool moved to has its own history, so what this card knew about the last one no longer holds.
  createEffect(
    on(
      () => props.url,
      () => {
        setLiveURL(undefined)
        setCanGoBack(undefined)
        setCanGoForward(undefined)
      },
      { defer: true },
    ),
  )

  let containerRef: HTMLDivElement | undefined
  let viewportRef: HTMLDivElement | undefined

  // Native WebContentsView bounds positioning and synchronization
  let lastLayout: string | undefined
  let layoutFrame: number | undefined
  let layoutUntil = 0

  // The page stays in main across card unmounts, so the card asks for it by session and tab. The
  // host returns an embed only for a tab that session owns.
  const [embedID, setEmbedID] = createSignal<string | undefined>(props.embedID)
  const [presentedLive, setPresentedLive] = createSignal(false)
  // What this card currently presents, so it gives back only a box it took.
  let presented: string | undefined

  // The tab this card shows. A tool names it; the host names the one it resolved when the tool named
  // none, which is what lets an opened page share a lease with the cards that later act on it.
  const [resolvedTabID, setResolvedTabID] = createSignal<string | undefined>()
  const namedTabID = createMemo(() => browserTabID(props.tabID))
  const tabID = createMemo(() => namedTabID() ?? resolvedTabID())

  // One native page sits in one box: of the cards for a tab, only the newest lays it out and the
  // others show what they did without a viewport. A second tab is a second page and keeps its own.
  const presentationKey = createMemo(() => `${props.sessionID ?? ""}/${tabID() ?? ""}`)
  const [token, setToken] = createSignal<number | undefined>()
  const isPresenter = createMemo(() => {
    const claim = token()

    return claim !== undefined && presenterToken(presentationKey()) === claim
  })

  // The chrome shows while this card holds the page, and also while no card holds one yet — the web
  // build, or the moment before a lookup answers. A live page therefore never multiplies, and a
  // host-less card still shows its placeholder instead of collapsing to a header.
  const showsViewport = createMemo(() => isPresenter() || presenterToken(presentationKey()) === undefined)

  const releaseClaim = () => {
    const claim = token()

    if (claim === undefined) return
    releasePresenter(claim)
    setToken(undefined)
  }

  // A card claims the box once it has a page to put there. Claiming earlier would take the box from
  // the card still showing the page, and leave it drawn where nothing is laid out until this card's
  // lookup answers — or for good, when it answers with no page.
  createEffect(
    on(
      () => [embedID(), presentationKey()] as const,
      ([embed, key]) => {
        if (embed === undefined) return releaseClaim()
        const claim = token()

        if (claim === undefined) return setToken(claimPresenter(key))
        movePresenter(claim, key)
      },
    ),
  )

  createEffect(() => {
    const provided = props.embedID
    const resolve = props.bridge?.resolveEmbed
    const sessionID = props.sessionID
    const tab = namedTabID()

    if (provided) return setEmbedID(provided)
    // No tab means the pane's focused one, which is where an opened page lands.
    if (!resolve || !sessionID) return setEmbedID(undefined)

    let live = true
    void resolve(sessionID, tab)
      .then((page) => {
        if (!live) return
        setResolvedTabID(page?.tabID)
        setEmbedID(page?.embed)
      })
      .catch(() => {
        if (!live) return
        setResolvedTabID(undefined)
        setEmbedID(undefined)
      })
    onCleanup(() => {
      live = false
    })
  })

  const releasePresented = () => {
    if (!presented) return
    props.bridge?.release?.(presented)
    presented = undefined
  }

  // Another tab in this card, or none left: the previous page goes back to the pane.
  createEffect(
    on(
      embedID,
      () => {
        lastLayout = undefined
        setPresentedLive(false)
        releasePresented()
      },
      { defer: true },
    ),
  )

  const hideNative = () => {
    const id = embedID()
    if (!props.bridge?.embed || !id) return
    props.bridge.embed(id)
    presented = id
  }

  const syncBounds = () => {
    const id = embedID()
    if (!props.bridge?.embed || !id || !isPresenter()) return
    // Before the viewport exists, or while it fills no box, the page has nowhere to go. Hiding it,
    // rather than guessing a box, keeps it off unrelated content until the card is measured.
    const rect = viewportRef?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) {
      if (lastLayout === "hidden") return
      lastLayout = "hidden"
      props.bridge.embed(id)
      presented = id
      setPresentedLive(false)
      return
    }
    // CSS px, which main converts to native DIPs with the window's zoom.
    const left = Math.round(rect.left)
    const top = Math.round(rect.top)
    const width = Math.max(0, Math.round(rect.width))
    const height = Math.max(0, Math.round(rect.height))

    // Check if occluded by popper/dialog elements
    const isOccluded =
      typeof document !== "undefined" &&
      Array.from(document.querySelectorAll('[data-popper-positioner]:not(:has([role="tooltip"]))')).some((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.width > 0 &&
          r.left < rect.left + rect.width &&
          r.left + r.width > rect.left &&
          r.top < rect.top + rect.height &&
          r.top + r.height > rect.top
        )
      })

    const clip = clippedViewport(viewportRef!, rect)
    const visible = clip.width > 0 && clip.height > 0 && !isOccluded && !props.error

    const layoutKey = `${id}:${visible}:${left}:${top}:${width}:${height}:${clip.x}:${clip.y}:${clip.width}:${clip.height}`
    if (layoutKey === lastLayout) return
    lastLayout = layoutKey

    const layout: BrowserBridgeLayout = {
      visible,
      bounds: { x: left, y: top, width, height },
      clip,
      viewport: {
        width: typeof window !== "undefined" ? window.innerWidth : 1000,
        height: typeof window !== "undefined" ? window.innerHeight : 700,
      },
      radius: 8,
    }

    props.bridge.embed(id, layout)
    presented = id
    setPresentedLive(visible)
  }

  const trackLayout = () => {
    layoutFrame = undefined
    syncBounds()

    if (performance.now() < layoutUntil) layoutFrame = requestAnimationFrame(trackLayout)
  }

  const scheduleLayout = (duration = 0) => {
    layoutUntil = Math.max(layoutUntil, performance.now() + duration)

    if (layoutFrame === undefined) layoutFrame = requestAnimationFrame(trackLayout)
  }
  const trackTransition = () => scheduleLayout(300)
  const settleTransition = () => scheduleLayout()

  createEffect(() => {
    if (embedID() && isPresenter()) syncBounds()
  })

  // A newer card took the box, so this card sends its bounds again only if it presents again.
  createEffect(
    on(
      isPresenter,
      (presenting) => {
        if (!presenting) lastLayout = undefined
      },
      { defer: true },
    ),
  )

  // Synchronize native view bounds on DOM resize and window scroll/resize
  createResizeObserver(() => viewportRef, syncBounds)

  if (typeof window !== "undefined") {
    window.addEventListener("resize", syncBounds)
    window.addEventListener("scroll", syncBounds, true)
    document.addEventListener("transitionrun", trackTransition)
    document.addEventListener("transitionend", settleTransition)
    document.addEventListener("transitioncancel", settleTransition)
    onCleanup(() => {
      window.removeEventListener("resize", syncBounds)
      window.removeEventListener("scroll", syncBounds, true)
      document.removeEventListener("transitionrun", trackTransition)
      document.removeEventListener("transitionend", settleTransition)
      document.removeEventListener("transitioncancel", settleTransition)
      if (layoutFrame !== undefined) cancelAnimationFrame(layoutFrame)
      releaseClaim()
      // Another card for this session still holds the page, so it keeps the box; this one was
      // already presenting nothing.
      if (presenterCount(presentationKey()) > 0) return
      releasePresented()
    })
  }

  return (
    <div
      ref={containerRef}
      data-component="embedded-browser-card"
      data-control-state={controlState()}
      data-expanded={isExpanded() ? "" : undefined}
      data-presenting={isPresenter() ? "" : undefined}
      class={`flex flex-col w-full rounded-[10px] border border-v2-border-border-subtle bg-v2-background-bg-base overflow-hidden shadow-sm transition-all duration-200 ${
        props.class ?? ""
      }`}
    >
      {/* Compact browser header */}
      <div
        data-slot="embedded-browser-header"
        class="flex items-center gap-2 px-3 py-1.5 bg-v2-background-bg-layer-02 border-b border-v2-border-border-subtle text-xs select-none min-h-[36px]"
      >
        {/* Globe / Lock Icon */}
        <div class="flex items-center text-v2-icon-icon-muted flex-shrink-0" title={i18n.t("ui.tool.browser")}>
          <Icon name="lock" size="small" />
        </div>

        {/* Which action this card records, so an older card still reads on its own. */}
        <Show when={props.label}>
          <span
            data-slot="embedded-browser-label"
            class="flex-shrink-0 text-[11px] font-medium text-v2-text-text-muted"
          >
            {props.label}
          </span>
        </Show>

        {/* Read-only URL presentation */}
        <div class="flex items-center flex-1 min-w-0 bg-v2-background-bg-base/70 px-2 py-0.5 rounded border border-v2-border-border-subtle/50 font-mono text-[11px] text-v2-text-text-muted truncate">
          <Show
            when={props.loading}
            fallback={<span class="truncate select-all cursor-text text-v2-text-text-base">{url()}</span>}
          >
            <TextShimmer text={url()} active class="truncate" />
          </Show>
        </div>

        {/* Action Controls. A card that does not hold the page records what it did instead. */}
        <Show when={showsViewport()}>
          <div data-slot="embedded-browser-controls" class="flex items-center gap-1.5 flex-shrink-0">
            {/* Who holds the page, as the backend last confirmed it. */}
            <span
              data-slot="embedded-browser-control-state"
              data-state={controlState()}
              role="status"
              class="flex items-center gap-1.5 whitespace-nowrap text-[11px] font-medium text-v2-text-text-muted"
            >
              <Show
                when={handoff().state === "waiting"}
                fallback={<span class="size-1.5 rounded-full bg-v2-icon-icon-muted" aria-hidden="true" />}
              >
                <Loader width={10} height={10} class="text-v2-text-text-muted" />
              </Show>
              {controlLabel()}
            </span>
            {/* The user's own navigation, authorized for the tab this card shows. */}
            <IconButton
              size="small"
              variant="ghost"
              data-slot="browser-back"
              icon={<Icon name="arrow-left" size="small" />}
              title={i18n.t("ui.tool.browser.back")}
              aria-label={i18n.t("ui.tool.browser.back")}
              disabled={moving() || canGoBack() === false}
              onClick={() => move("back")}
            />
            <IconButton
              size="small"
              variant="ghost"
              data-slot="browser-forward"
              icon={<Icon name="arrow-right" size="small" />}
              title={i18n.t("ui.tool.browser.forward")}
              aria-label={i18n.t("ui.tool.browser.forward")}
              disabled={moving() || canGoForward() === false}
              onClick={() => move("forward")}
            />
            <IconButton
              size="small"
              variant="ghost"
              data-slot="browser-reload"
              icon={<Icon name="refresh-cw" size="small" />}
              title={i18n.t("ui.tool.browser.reload")}
              aria-label={i18n.t("ui.tool.browser.reload")}
              disabled={moving()}
              onClick={() => move("reload")}
            />
            {/* The page's scale: a step either way, back to 100%, or back to fitting the panel. */}
            <Show when={props.bridge?.zoom && props.sessionID}>
              <div data-slot="embedded-browser-zoom" class="flex items-center gap-0.5 flex-shrink-0">
                <IconButton
                  size="small"
                  variant="ghost"
                  data-slot="browser-zoom-out"
                  icon={<Icon name="minus" size="small" />}
                  title={i18n.t("ui.tool.browser.zoomOut")}
                  aria-label={i18n.t("ui.tool.browser.zoomOut")}
                  onClick={() => zoomPage("out")}
                />
                <IconButton
                  size="small"
                  variant="ghost"
                  data-slot="browser-zoom-in"
                  icon={<Icon name="plus" size="small" />}
                  title={i18n.t("ui.tool.browser.zoomIn")}
                  aria-label={i18n.t("ui.tool.browser.zoomIn")}
                  onClick={() => zoomPage("in")}
                />
                <IconButton
                  size="small"
                  variant="ghost"
                  data-slot="browser-zoom-reset"
                  icon={<Icon name="reset" size="small" />}
                  title={i18n.t("ui.tool.browser.zoomReset")}
                  aria-label={i18n.t("ui.tool.browser.zoomReset")}
                  onClick={() => zoomPage("reset")}
                />
                <IconButton
                  size="small"
                  variant="ghost"
                  data-slot="browser-zoom-fit"
                  icon={<Icon name="fit-panel" size="small" />}
                  title={i18n.t("ui.tool.browser.zoomFit")}
                  aria-label={i18n.t("ui.tool.browser.zoomFit")}
                  onClick={() => zoomPage("auto")}
                />
              </div>
            </Show>

            {/* Ownership Toggle Action */}
            <button
              type="button"
              data-slot="take-control-button"
              style={{ display: isUserControl() ? "none" : "inline-flex" }}
              class="items-center h-6 px-2 text-[11px] gap-1 font-medium text-v2-text-text-base rounded border border-v2-border-border-subtle hover:bg-v2-background-bg-layer-03 transition-colors select-none disabled:opacity-50"
              disabled={handoff().state === "waiting"}
              aria-busy={handoff().state === "waiting"}
              onClick={handleTakeControl}
            >
              <Icon name="cursor" size="small" />
              <span>{i18n.t("ui.tool.browser.takeControl")}</span>
            </button>
            <button
              type="button"
              data-slot="return-control-button"
              style={{ display: isUserControl() ? "inline-flex" : "none" }}
              class="items-center h-6 px-2 text-[11px] gap-1 font-medium text-v2-text-text-inverse bg-v2-text-text-base rounded hover:opacity-90 transition-opacity select-none disabled:opacity-50"
              disabled={handoff().state === "waiting"}
              aria-busy={handoff().state === "waiting"}
              onClick={handleReturnControl}
            >
              <Icon name="sparkle" size="small" />
              <span>{i18n.t("ui.tool.browser.returnToAI")}</span>
            </button>

            {/* Expand / Collapse Button */}
            <IconButton
              size="small"
              variant="ghost"
              icon={<Icon name={isExpanded() ? "collapse" : "expand"} size="small" />}
              title={i18n.t(isExpanded() ? "ui.message.collapse" : "ui.message.expand")}
              aria-label={i18n.t(isExpanded() ? "ui.message.collapse" : "ui.message.expand")}
              onClick={toggleExpand}
            />

            {/* Close Button */}
            <Show when={hasClose()}>
              <IconButton
                size="small"
                variant="ghost"
                icon={<Icon name="close" size="small" />}
                title={i18n.t("ui.common.close")}
                aria-label={i18n.t("ui.common.close")}
                onClick={handleClose}
              />
            </Show>
          </div>
        </Show>
      </div>

      {/* A control change the backend refused or could not answer. */}
      <Show when={handoff().error || (zoomFailed() ? i18n.t("ui.tool.browser.zoomFailed") : undefined)}>
        {(message) => (
          <div
            data-slot="embedded-browser-request-error"
            role="status"
            class="px-3 py-1.5 text-[11px] bg-v2-background-bg-feedback-error/10 text-v2-text-feedback-error border-b border-v2-border-border-subtle truncate"
          >
            {message()}
          </div>
        )}
      </Show>

      {/* Navigation or browser error indicator */}
      <Show when={props.error}>
        {(err) => (
          <div
            data-slot="embedded-browser-error"
            class="px-3 py-2 text-xs bg-v2-background-bg-feedback-error/10 text-v2-text-feedback-error border-b border-v2-border-border-subtle flex items-center gap-2"
          >
            <span class="font-medium">{i18n.t("ui.toolErrorCard.failed")}:</span>
            <span class="truncate">{err()}</span>
          </div>
        )}
      </Show>

      {/* Viewport container for native WebContentsView positioning or placeholder */}
      <Show when={showsViewport()}>
        <div
          ref={(element) => {
            viewportRef = element
            // Lay the page out once the viewport is in the document and has a size.
            queueMicrotask(syncBounds)
          }}
          data-slot="embedded-browser-viewport"
          style={{ height: isExpanded() ? "560px" : "340px" }}
          class="relative w-full bg-v2-background-bg-base transition-[height] duration-200 flex items-center justify-center overflow-hidden"
        >
          {/* Placeholder rendered behind native Electron view or in web/test environment */}
          <div
            data-slot="embedded-browser-placeholder"
            aria-hidden={presentedLive() ? "true" : undefined}
            class="size-full flex flex-col items-center justify-center text-center p-6 text-v2-text-text-muted"
            style={{ visibility: presentedLive() ? "hidden" : "visible" }}
          >
            <Show
              when={!props.error}
              fallback={
                <div class="flex flex-col items-center gap-2">
                  <Icon name="globe" size="large" class="text-v2-icon-icon-muted opacity-50" />
                  <span class="text-xs text-v2-text-feedback-error">{props.error}</span>
                </div>
              }
            >
              <div class="flex flex-col items-center gap-2">
                <Icon name="globe" size="large" class="text-v2-icon-icon-muted opacity-40 animate-pulse" />
                <div class="text-xs font-medium text-v2-text-text-base">{url()}</div>
                <Show when={props.loading}>
                  <TextShimmer text={i18n.t("ui.tool.browser")} active class="text-xs text-v2-text-text-muted" />
                </Show>
              </div>
            </Show>
          </div>

          {props.children}
        </div>
      </Show>
    </div>
  )
}

/** Intersects a native page with every DOM ancestor that clips it. */
function clippedViewport(element: HTMLElement, rect: DOMRect) {
  const initial = {
    left: Math.max(0, rect.left),
    top: Math.max(0, rect.top),
    right: Math.min(window.innerWidth, rect.right),
    bottom: Math.min(window.innerHeight, rect.bottom),
  }

  const clipped = Array.from(element.parentElement ? ancestors(element.parentElement) : []).reduce((box, ancestor) => {
    const style = getComputedStyle(ancestor)
    const bounds = ancestor.getBoundingClientRect()
    const clipsX = style.overflowX !== "visible"
    const clipsY = style.overflowY !== "visible"

    return {
      left: clipsX ? Math.max(box.left, bounds.left) : box.left,
      top: clipsY ? Math.max(box.top, bounds.top) : box.top,
      right: clipsX ? Math.min(box.right, bounds.right) : box.right,
      bottom: clipsY ? Math.min(box.bottom, bounds.bottom) : box.bottom,
    }
  }, initial)

  const left = Math.round(Math.max(clipped.left, rect.left))
  const top = Math.round(Math.max(clipped.top, rect.top))
  const right = Math.round(Math.max(left, Math.min(clipped.right, rect.right)))
  const bottom = Math.round(Math.max(top, Math.min(clipped.bottom, rect.bottom)))

  return { x: left, y: top, width: right - left, height: bottom - top }
}

function* ancestors(element: HTMLElement): Generator<HTMLElement> {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) yield current
}
