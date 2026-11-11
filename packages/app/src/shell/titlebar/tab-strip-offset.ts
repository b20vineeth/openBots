/**
 * The leading width the titlebar reserves so the tab strip starts at the main workspace boundary
 * rather than beside the OpenBots branding.
 *
 * The rail and the contextual sidebar are sized by the shell's layout variables, so the strip follows
 * them when the sidebar expands, collapses or is resized. Nothing here is tied to a screen width.
 */
export const RAIL_WIDTH = "var(--ob-rail-width, 48px)"

export const SIDEBAR_PANEL_WIDTH = "var(--ob-sidebar-panel-width, 248px)"

export function tabStripLeadingWidth(collapsed: boolean) {
  return collapsed ? RAIL_WIDTH : `calc(${RAIL_WIDTH} + ${SIDEBAR_PANEL_WIDTH})`
}
