import { randomUUID } from "node:crypto"
import { ImageView, screen, View, type BrowserWindow, type WebContentsView } from "electron"
import type { BridgeLayout } from "@openbots/gui-extensions/sdk/bridge"
import type { Embed } from "@openbots/gui-extensions/sdk/main"
import { createCornerImages } from "../native/corners"
import type { Instance } from "./lifecycle"
import { createPresentation, present, release, type Presentation } from "./presentation"

type Entry = {
  /** The extension instance that created the embed. */
  readonly owner: Instance
  readonly window: BrowserWindow
  readonly windowID: number
  readonly surface: View
  readonly view: WebContentsView
  readonly corners: readonly ImageView[]
  cornerKey: string
  layout?: BridgeLayout
  /** Who holds the box, and the pane's layout the box returns to. */
  presentation: Presentation<BridgeLayout>
  shown: boolean
  /** Whether the view was on screen after the last apply. */
  onscreen: boolean
  readonly listeners: Set<(visible: boolean) => void>
}

// A box edge this many CSS px from the window edge follows it while the renderer's layout catches up.
const WINDOW_GUTTER = 24

/**
 * The web pages main extensions hand to the host. Each stays hidden until its window's renderer lays
 * it out and the extension shows it. Renderers measure in CSS px and native views take DIPs, so the
 * placement scales by the window's zoom.
 */
export function createEmbeds() {
  const entries = new Map<string, Entry>()
  const resizing = new WeakSet<BrowserWindow>()

  const apply = (entry: Entry) => {
    if (entry.window.isDestroyed()) return
    const layout = entry.layout?.bounds
    const clip = entry.layout?.clip
    const viewport = entry.layout?.viewport
    const zoom = entry.window.webContents.getZoomFactor()
    const toDIP = (value: number) => value * zoom
    const box = layout && {
      x: toDIP(layout.x),
      y: toDIP(layout.y),
      width: toDIP(layout.width),
      height: toDIP(layout.height),
    }
    const clipped = clip && {
      x: toDIP(clip.x),
      y: toDIP(clip.y),
      width: toDIP(clip.width),
      height: toDIP(clip.height),
    }
    const seen = viewport && { width: toDIP(viewport.width), height: toDIP(viewport.height) }
    // The renderer measures a frame or more behind a window resize. Edges beside the window
    // edge follow it now, so the view and its corner masks do not trail inside the panel.
    // This assumes the box takes the whole change, as the side panel beside the fixed-width chat does.
    // A presented card plays a box it measured itself: stretching it to the window would cover
    // whatever sits beside and below the card.
    const [width = 0, height = 0] = entry.window.getContentSize()
    const pane = !entry.layout?.presenter

    // The renderer's viewport is whole CSS px, so it can be off by one CSS px plus rounding; that is not a resize.
    const follow = (inset: number, change: number) =>
      inset <= WINDOW_GUTTER * zoom && Math.abs(change) >= zoom + 1 ? change : 0

    const dx = pane && box && seen ? follow(seen.width - box.x - box.width, width - seen.width) : 0
    const dy = pane && box && seen ? follow(seen.height - box.y - box.height, height - seen.height) : 0

    // Renderer measurements are fractional; native views take whole DIPs.
    const bounds = box && {
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.width + dx),
      height: Math.round(box.height + dy),
    }
    const visibleBounds = bounds && clipped
      ? {
          x: Math.max(bounds.x, Math.round(clipped.x)),
          y: Math.max(bounds.y, Math.round(clipped.y)),
          right: Math.min(bounds.x + bounds.width, Math.round(clipped.x + clipped.width)),
          bottom: Math.min(bounds.y + bounds.height, Math.round(clipped.y + clipped.height)),
        }
      : bounds && { x: bounds.x, y: bounds.y, right: bounds.x + bounds.width, bottom: bounds.y + bounds.height }
    const surface = visibleBounds && {
      x: visibleBounds.x,
      y: visibleBounds.y,
      width: Math.max(0, visibleBounds.right - visibleBounds.x),
      height: Math.max(0, visibleBounds.bottom - visibleBounds.y),
    }

    const placed = !!entry.layout?.visible && !!bounds && !!surface && surface.width > 0 && surface.height > 0

    if (placed && bounds && surface) {
      entry.surface.setBounds(surface)
      entry.view.setBounds({
        x: bounds.x - surface.x,
        y: bounds.y - surface.y,
        width: bounds.width,
        height: bounds.height,
      })

      const size = Math.min(
        Math.round(toDIP(entry.layout?.radius ?? 0)),
        Math.floor(bounds.width / 2),
        Math.floor(bounds.height / 2),
      )

      const background = entry.layout?.background
      const border = entry.layout?.border
      const scale = screen.getDisplayMatching(entry.window.getBounds()).scaleFactor

      const key =
        background && size > 0 ? `${background}:${size}:${scale}:${border?.color ?? ""}:${border?.width ?? ""}` : ""

      if (background && key && key !== entry.cornerKey)
        createCornerImages(background, size, scale, border).forEach((image, index) =>
          entry.corners[index]?.setImage(image),
        )
      entry.cornerKey = key
      // Plain bounds apply in the same frame as the view's; animated ones land a frame later,
      // which exposes a square page corner whenever the panel moves.
      entry.corners.forEach((corner, index) =>
        corner.setBounds({
          x: bounds.x - surface.x + (index ? bounds.width - size : 0),
          y: bounds.y - surface.y + bounds.height - size,
          width: size,
          height: size,
        }),
      )
    }

    // Keep the corner layers up while the box is laid out, even before the page shows.
    // Over the DOM card they match its own rounded corners.
    const visible = placed && entry.shown
    entry.surface.setVisible(visible)
    entry.corners.forEach((corner) => corner.setVisible(placed && !!entry.cornerKey))
    entry.view.setVisible(visible)

    if (visible === entry.onscreen) return
    entry.onscreen = visible
    entry.listeners.forEach((listener) => listener(visible))
  }

  const remove = (id: string) => {
    const entry = entries.get(id)

    if (!entry) return
    entries.delete(id)
    entry.listeners.clear()

    if (entry.window.isDestroyed()) return
    entry.surface.setVisible(false)
    entry.surface.removeChildView(entry.view)
    entry.corners.forEach((corner) => entry.surface.removeChildView(corner))
    entry.window.contentView.removeChildView(entry.surface)
  }

  const owned = (windowID: number, id: string) => {
    const entry = entries.get(id)

    return entry?.windowID === windowID ? entry : undefined
  }

  return {
    create(owner: Instance, view: WebContentsView, window: BrowserWindow): Embed {
      const id = randomUUID()

      if (!resizing.has(window)) {
        resizing.add(window)
        window.on("resize", () => entries.forEach((entry) => entry.window === window && apply(entry)))
      }

      const corners = [new ImageView(), new ImageView()]
      const surface = new View()
      view.setVisible(false)
      surface.setVisible(false)
      surface.addChildView(view)
      corners.forEach((corner) => {
        // Painting above a WebContentsView needs a composited layer; a zero blur creates one
        // without an animated bounds update.
        corner.setBackgroundBlur(0)
        corner.setVisible(false)
        surface.addChildView(corner)
      })
      window.contentView.addChildView(surface)

      const entry: Entry = {
        owner,
        window,
        windowID: window.id,
        surface,
        view,
        corners,
        cornerKey: "",
        presentation: createPresentation(),
        shown: false,
        onscreen: false,
        listeners: new Set(),
      }

      entries.set(id, entry)

      return {
        id,
        show(visible) {
          entry.shown = visible

          if (entries.get(id) === entry) apply(entry)
        },
        on(_event, handler) {
          entry.listeners.add(handler)

          return () => {
            entry.listeners.delete(handler)
          }
        },
        capture: () => capture(entry),
        dispose: () => remove(id),
      }
    },
    layout(windowID: number, id: string, layout?: BridgeLayout) {
      const entry = owned(windowID, id)

      if (!entry) return

      const next = present(entry.presentation, layout)

      if (!next.apply) return
      entry.layout = next.layout
      apply(entry)
    },
    /** Hands the box back to the extension pane, or hides it when the pane laid nothing out. */
    release(windowID: number, id: string) {
      const entry = owned(windowID, id)

      if (!entry) return
      entry.layout = release(entry.presentation).layout
      apply(entry)
    },
    capture(windowID: number, id: string) {
      const entry = owned(windowID, id)

      return entry ? capture(entry) : Promise.resolve(undefined)
    },
    /** The window's renderer is reloading; it lays its embeds out again once it is back. */
    reset(windowID: number) {
      entries.forEach((entry) => {
        if (entry.windowID !== windowID) return
        entry.layout = undefined
        apply(entry)
      })
    },
    releaseWindow(windowID: number) {
      entries.forEach((entry, id) => {
        if (entry.windowID === windowID) remove(id)
      })
    },
    /** Releases one extension instance's embeds; a replacement of the same extension keeps its own. */
    releaseOwner(owner: Instance) {
      entries.forEach((entry, id) => {
        if (entry.owner === owner) remove(id)
      })
    },
  }
}

// Freezes the shown page so the renderer can paint it under DOM overlays while the view hides.
async function capture(entry: Entry) {
  if (entry.window.isDestroyed() || entry.view.webContents.isDestroyed() || !entry.view.getVisible()) return
  const image = await entry.view.webContents.capturePage()

  return image.isEmpty() ? undefined : image
}
