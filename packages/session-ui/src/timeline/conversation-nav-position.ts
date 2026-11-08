export type NavAnchor = { top: number; bottom: number; left: number; right: number }
export type NavPanelSize = { width: number; height: number }
export type NavViewport = { width: number; height: number }
export type NavPlacement = { top: number; left: number; maxHeight: number }

/**
 * Places the conversation navigation panel beside its trigger without leaving the viewport.
 *
 * The panel opens below the trigger when it fits, flips above when there is more room there,
 * and is clamped horizontally so a narrow window cannot push it off screen.
 */
export function positionConversationNav(input: {
  anchor: NavAnchor
  panel: NavPanelSize
  viewport: NavViewport
  margin?: number
  gap?: number
}): NavPlacement {
  const margin = input.margin ?? 8
  const gap = input.gap ?? 6
  const width = Math.max(0, Math.min(input.panel.width, input.viewport.width - margin * 2))
  // A header can overflow horizontally, so an anchor may sit outside the visible viewport.
  // Clamping it here keeps the panel reachable instead of inheriting that overflow.
  const anchorRight = Math.min(input.anchor.right, input.viewport.width - margin)
  const anchorBottom = Math.min(input.anchor.bottom, input.viewport.height - margin)
  const anchorTop = Math.min(input.anchor.top, anchorBottom)
  // Header tools sit in the right quarter of the window. Right-aligning those panels to the window
  // edge instead of the trigger clears the centred reading column below the header.
  const alignToEdge = anchorRight >= input.viewport.width * 0.8
  const preferredRight = alignToEdge ? input.viewport.width - margin : anchorRight
  const below = input.viewport.height - anchorBottom - gap - margin
  const above = anchorTop - gap - margin
  // Flipping only helps when the space above is genuinely larger; otherwise the panel stays anchored below.
  const placeAbove = input.panel.height > below && above > below
  const available = Math.max(0, placeAbove ? above : below)
  const height = Math.min(input.panel.height, available)
  const left = Math.min(
    Math.max(margin, preferredRight - width),
    Math.max(margin, input.viewport.width - margin - width),
  )

  return {
    top: Math.max(margin, placeAbove ? anchorTop - gap - height : anchorBottom + gap),
    left,
    maxHeight: available,
  }
}
