/**
 * Native macOS window metrics the renderer has to reserve.
 *
 * These mirror the window options in `packages/desktop/src/main/windows/appearance.ts`:
 * `trafficLightPosition: { x: 14, y: 14 }` with the standard 14px buttons on a 20px pitch.
 * The sidebar owns the window's left edge, so it reserves the controls' height; the titlebar only
 * clears whatever part of the group overhangs the 52px navigation rail.
 */
export const MAC_TRAFFIC_LIGHTS_WIDTH = 68

export const MAC_TRAFFIC_LIGHTS_TOP_INSET = 36

export const MAC_TRAFFIC_LIGHTS_TOP_CLEARANCE = 28

export const MAC_TRAFFIC_LIGHTS_OVERHANG = 20
