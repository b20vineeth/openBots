/**
 * The visualization contract shared by the chat renderer and the three visualization skills.
 *
 * Model output is untrusted input. A diagram is accepted only as Mermaid source of a known kind with
 * no directive, callback or script surface, and a chart is accepted only as a declarative JSON option
 * that passes a strict allowlist. Nothing here evaluates code, and nothing widens what a message can do.
 */

import { Schema } from "effect"

export type Visualization =
  | { readonly type: "mermaid"; readonly title: string; readonly source: string; readonly kind: MermaidKind }
  | { readonly type: "echarts"; readonly title: string; readonly option: ChartOption }

export type MermaidKind =
  | "flowchart"
  | "sequenceDiagram"
  | "classDiagram"
  | "stateDiagram"
  | "erDiagram"
  | "journey"
  | "gantt"
  | "gitGraph"
  | "mindmap"
  | "timeline"
  | "requirementDiagram"
  | "quadrantChart"
  | "pie"
  | "xychart"
  | "block"

/** Every value a chart configuration may contain. Nothing executable can be represented. */
export type JsonValue = typeof Schema.Json.Type

export type JsonObject = { readonly [key: string]: JsonValue }

export type ChartOption = JsonObject

export type Reading<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string }

/** The leading token of each supported diagram, mapped to the kind it declares. */
const MERMAID_KINDS: ReadonlyArray<readonly [string, MermaidKind]> = [
  ["flowchart", "flowchart"],
  ["graph", "flowchart"],
  ["sequencediagram", "sequenceDiagram"],
  ["classdiagram", "classDiagram"],
  ["statediagram", "stateDiagram"],
  ["erdiagram", "erDiagram"],
  ["journey", "journey"],
  ["gantt", "gantt"],
  ["gitgraph", "gitGraph"],
  ["mindmap", "mindmap"],
  ["timeline", "timeline"],
  ["requirementdiagram", "requirementDiagram"],
  ["quadrantchart", "quadrantChart"],
  ["pie", "pie"],
  ["xychart-beta", "xychart"],
  ["xychart", "xychart"],
  ["block-beta", "block"],
  ["block", "block"],
]

export const MAX_MERMAID_CHARS = 40_000

export const MAX_MERMAID_NODES = 500

export const MAX_CHART_SERIES = 24

export const MAX_CHART_POINTS = 20_000

export const MAX_CHART_CHARS = 200_000

const SERIES_TYPES = new Set([
  "bar",
  "line",
  "pie",
  "scatter",
  "effectScatter",
  "radar",
  "funnel",
  "gauge",
  "heatmap",
  "graph",
  "treemap",
  "sunburst",
  "boxplot",
  "candlestick",
  "themeRiver",
  "map",
  "pictorialBar",
])

/** Every top-level key the renderer will pass to ECharts. Anything else is refused, not dropped. */
const OPTION_KEYS = new Set([
  "animation",
  "color",
  "dataset",
  "grid",
  "legend",
  "series",
  "title",
  "tooltip",
  "xAxis",
  "yAxis",
  "radar",
  "visualMap",
  "singleAxis",
  "radiusAxis",
  "angleAxis",
  "polar",
  "aria",
  "textStyle",
])

/** Keys that may not appear anywhere inside the option: they either execute or mutate prototypes. */
const FORBIDDEN_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "function",
  "renderItem",
  "graphic",
  "formatter",
  "toolbox",
  "dataView",
  "restore",
  "saveAsImage",
])

const decodeJson = Schema.decodeUnknownSync(Schema.Json)

const isJsonText = Schema.is(Schema.String)

const isJsonNumber = Schema.is(Schema.Number)

const isJsonRecord = Schema.is(Schema.Record(Schema.String, Schema.Json))

export function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return value !== undefined && value !== null && !Array.isArray(value) && isJsonRecord(value)
}

function isJsonArray(value: JsonValue | undefined): value is ReadonlyArray<JsonValue> {
  return Array.isArray(value)
}

/** Which renderer a fenced block asks for. Unknown languages are ordinary code. */
export function visualizationLanguage(language: string | undefined): "mermaid" | "echarts" | undefined {
  const value = language?.toLowerCase()

  if (value === "mermaid") return "mermaid"

  if (value === "echarts") return "echarts"
}

export function readMermaid(source: string, title = "Diagram"): Reading<Extract<Visualization, { type: "mermaid" }>> {
  const text = source.trim()

  if (text.length === 0) return { ok: false, error: "The diagram source is empty." }

  if (text.length > MAX_MERMAID_CHARS) {
    return { ok: false, error: `The diagram source is larger than ${MAX_MERMAID_CHARS} characters.` }
  }

  const lines = text.split(/\r?\n/)
  const significant = lines.map((line) => line.trim()).filter((line) => line.length > 0 && !line.startsWith("%%"))
  const header = significant[0]?.toLowerCase() ?? ""

  if (header.length === 0) return { ok: false, error: "The diagram source has no content to render." }

  // A directive can change the renderer's own security settings, so it is never part of a diagram.
  if (header.startsWith("%%{")) return { ok: false, error: "Mermaid directives are not allowed in generated diagrams." }

  const kind = MERMAID_KINDS.find(
    ([token]) => header === token || header.startsWith(`${token} `) || header.startsWith(`${token}-`),
  )?.[1]

  if (kind === undefined) return { ok: false, error: `"${significant[0]}" is not a supported diagram type.` }

  if (significant.length > MAX_MERMAID_NODES) {
    return { ok: false, error: `The diagram has more than ${MAX_MERMAID_NODES} lines of content.` }
  }

  const unsafe = findUnsafeMermaid(lines)

  if (unsafe !== undefined) return { ok: false, error: unsafe }

  return { ok: true, value: { type: "mermaid", kind, title: safeTitle(titled(lines) ?? title), source: text } }
}

/**
 * A diagram's own name: Mermaid's `title` statement, or the `%% title:` comment the skills are asked
 * to write, which works for every diagram type.
 */
function titled(lines: readonly string[]) {
  for (const line of lines) {
    const match = /^\s*(?:title\s+|%%\s*title:\s*)(.+)$/i.exec(line)

    if (match?.[1]) return match[1]
  }
}

function findUnsafeMermaid(lines: readonly string[]) {
  for (const line of lines) {
    const value = line.trim().toLowerCase()

    if (value.startsWith("%%{")) return "Mermaid directives are not allowed in generated diagrams."

    // `click` attaches a link or a callback to a node; both leave the diagram for somewhere unverified.
    if (value.startsWith("click ")) return "Node click handlers are not allowed in generated diagrams."

    if (value.includes("javascript:")) return "Script URLs are not allowed in generated diagrams."

    if (value.includes("<script")) return "Embedded scripts are not allowed in generated diagrams."
  }
}

export function readChart(source: string, title = "Chart"): Reading<Extract<Visualization, { type: "echarts" }>> {
  const text = source.trim()

  if (text.length === 0) return { ok: false, error: "The chart configuration is empty." }

  if (text.length > MAX_CHART_CHARS) {
    return { ok: false, error: `The chart configuration is larger than ${MAX_CHART_CHARS} characters.` }
  }

  const parsed = parseJson(text)

  if (parsed === undefined) return { ok: false, error: "The chart configuration is not valid JSON." }

  const invalid = inspectChart(parsed)

  if (invalid !== undefined) return { ok: false, error: invalid }

  // Re-read through the JSON object schema, so ECharts receives plain data and no prototype at all.
  const option = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Json))(parsed)

  return { ok: true, value: { type: "echarts", title: safeTitle(chartHeading(option) ?? title), option } }
}

/** A chart's own heading is the best name the panel has for it. */
function chartHeading(option: ChartOption) {
  const heading = option.title

  if (!isJsonObject(heading)) return

  const text = heading.text

  return isJsonText(text) ? text : undefined
}

function parseJson(text: string): JsonValue | undefined {
  try {
    return decodeJson(JSON.parse(text))
  } catch {
    return undefined
  }
}

function inspectChart(value: JsonValue): string | undefined {
  if (!isJsonObject(value)) return "The chart configuration must be a JSON object."

  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return `"${key}" is not an allowed chart setting.`

    if (!OPTION_KEYS.has(key)) return `"${key}" is not a supported chart setting.`
  }

  const series = value.series

  if (!isJsonArray(series) || series.length === 0) return "A chart needs at least one series."

  if (series.length > MAX_CHART_SERIES) return `A chart may have at most ${MAX_CHART_SERIES} series.`

  for (const item of series) {
    if (!isJsonObject(item)) return "Every series must be an object."

    const type = item.type

    if (!isJsonText(type) || !SERIES_TYPES.has(type)) return `"${String(type)}" is not a supported series type.`

    if (item.data !== undefined && !isJsonArray(item.data)) return "Every series needs a data array."

    const unsafe = walk(item)

    if (unsafe !== undefined) return unsafe
  }

  const points = countPoints(value)

  if (points > MAX_CHART_POINTS) return `The chart has ${points} points, more than the ${MAX_CHART_POINTS} allowed.`

  return walk(value)
}

/** Rejects executable, prototype-mutating or non-data values anywhere in the option. */
function walk(value: JsonValue, depth = 0): string | undefined {
  if (depth > 32) return "The chart configuration is nested too deeply."

  if (value === null) return

  if (isJsonNumber(value)) return Number.isFinite(value) ? undefined : "Chart numbers must be finite."

  if (isJsonText(value)) return

  if (value === true || value === false) return

  if (isJsonArray(value)) {
    for (const item of value) {
      const invalid = walk(item, depth + 1)

      if (invalid !== undefined) return invalid
    }

    return
  }

  if (!isJsonObject(value)) return "The chart configuration contains an unsupported value."

  for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) return `"${key}" is not an allowed chart setting.`

    const invalid = walk(item, depth + 1)

    if (invalid !== undefined) return invalid
  }
}

function countPoints(option: ChartOption) {
  const series = option.series

  if (!isJsonArray(series)) return 0

  return series.reduce<number>((total, item) => {
    const data = isJsonObject(item) ? item.data : undefined

    return total + (isJsonArray(data) ? data.length : 0)
  }, 0)
}

export function safeTitle(title: string) {
  const text = title.trim().replaceAll(/\s+/g, " ")

  if (text.length === 0) return "Visualization"

  if (text.length <= 80) return text

  return `${text.slice(0, 79)}…`
}

/** A filename a save dialog can offer on both Windows and macOS. */
export function visualizationFilename(title: string, extension: "svg" | "png") {
  const base = safeTitle(title)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 60)

  return `${base.length > 0 ? base : "visualization"}.${extension}`
}
