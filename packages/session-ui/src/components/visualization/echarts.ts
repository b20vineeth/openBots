/** ECharts is loaded on first use: a conversation with no charts never pays for the bundle. */
let loading: Promise<typeof import("echarts")> | undefined

export function loadEcharts() {
  return (loading ??= import("echarts"))
}

export type ColorScheme = "light" | "dark"

export function colorScheme(): ColorScheme {
  return document.documentElement.dataset.colorScheme === "light" ? "light" : "dark"
}

/** The surface an exported PNG is drawn on, so a dark-theme chart is not exported on white. */
export function chartBackground() {
  return colorScheme() === "light" ? "#ffffff" : "#161616"
}
