import { createEffect, createMemo, createSignal, on, onCleanup, Show, type JSX } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { TextShimmer } from "@openbots/ui/text-shimmer"
import { useI18n } from "@openbots/ui/context/i18n"
import { createResizeObserver } from "@solid-primitives/resize-observer"

import { claimPresenter, movePresenter, presenterCount, presenterToken, releasePresenter } from "./browser-presenters"
import { browserTabID } from "./browser-operations"
import type { BrowserEmbedLayout, BrowserOwnership, BrowserPage } from "../context/data"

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
  /** Resolves false when the backend keeps the owner it already had. */
  transitionOwnership?(sessionID: string, to: BrowserOwnership): Promise<boolean> | boolean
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

    void Promise.resolve(acknowledge(sessionID, state))
      .then((accepted) => {
        if (accepted) applyOwnership(state)
      })
      .catch(() => undefined)
  }

  const handleTakeControl = () => transition("USER_CONTROL")

  const handleReturnControl = () => transition("AI_CONTROL")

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

  const url = createMemo(() => {
    const raw = props.url?.trim()
    return raw && raw.length > 0 ? raw : "about:blank"
  })

  let containerRef: HTMLDivElement | undefined
  let viewportRef: HTMLDivElement | undefined

  // Native WebContentsView bounds positioning and synchronization
  let lastLayout: string | undefined

  // The page stays in main across card unmounts, so the card asks for it by session and tab. The
  // host returns an embed only for a tab that session owns.
  const [embedID, setEmbedID] = createSignal<string | undefined>(props.embedID)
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

    const visible = width > 0 && height > 0 && !isOccluded && !props.error

    const layoutKey = `${id}:${visible}:${left}:${top}:${width}:${height}`
    if (layoutKey === lastLayout) return
    lastLayout = layoutKey

    const layout: BrowserBridgeLayout = {
      visible,
      bounds: { x: left, y: top, width, height },
      viewport: {
        width: typeof window !== "undefined" ? window.innerWidth : 1000,
        height: typeof window !== "undefined" ? window.innerHeight : 700,
      },
      radius: 8,
    }

    props.bridge.embed(id, layout)
    presented = id
  }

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
    onCleanup(() => {
      window.removeEventListener("resize", syncBounds)
      window.removeEventListener("scroll", syncBounds, true)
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
            {/* Ownership Toggle Action */}
            <button
              type="button"
              data-slot="take-control-button"
              style={{ display: isUserControl() ? "none" : "inline-flex" }}
              class="items-center h-6 px-2 text-[11px] gap-1 font-medium text-v2-text-text-base rounded border border-v2-border-border-subtle hover:bg-v2-background-bg-layer-03 transition-colors select-none"
              onClick={handleTakeControl}
            >
              <Icon name="cursor" size="small" />
              <span>Take Control</span>
            </button>
            <button
              type="button"
              data-slot="return-control-button"
              style={{ display: isUserControl() ? "inline-flex" : "none" }}
              class="items-center h-6 px-2 text-[11px] gap-1 font-medium text-v2-text-text-inverted bg-v2-text-text-base rounded hover:opacity-90 transition-opacity select-none"
              onClick={handleReturnControl}
            >
              <Icon name="sparkle" size="small" />
              <span>Return to AI</span>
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
            class="size-full flex flex-col items-center justify-center text-center p-6 text-v2-text-text-muted"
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
