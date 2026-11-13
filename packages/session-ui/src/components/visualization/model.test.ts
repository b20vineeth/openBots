import { describe, expect, test } from "bun:test"
import {
  MAX_CHART_POINTS,
  MAX_MERMAID_CHARS,
  readChart,
  readMermaid,
  safeTitle,
  visualizationFilename,
  visualizationLanguage,
} from "./model"

describe("visualizationLanguage", () => {
  const cases: ReadonlyArray<readonly [string | undefined, "mermaid" | "echarts" | undefined]> = [
    ["mermaid", "mermaid"],
    ["MERMAID", "mermaid"],
    ["echarts", "echarts"],
    ["ts", undefined],
    [undefined, undefined],
  ]

  test.each(cases)("maps %s to %s", (language, expected) => {
    expect(visualizationLanguage(language)).toBe(expected)
  })
})

describe("readMermaid", () => {
  test.each([
    ["flowchart LR\n  A --> B"],
    ["graph TD\n  A --> B"],
    ["sequenceDiagram\n  Alice->>Bob: Hi"],
    ["erDiagram\n  USER ||--o{ ORDER : places"],
    ["stateDiagram-v2\n  [*] --> Idle"],
    ["mindmap\n  root((OpenBots))"],
    ["gantt\n  title Phase 1\n  section Build\n  Task :a1, 2026-01-01, 3d"],
  ])("accepts %s", (source) => {
    const result = readMermaid(source)

    expect(result.ok).toBe(true)
  })

  test("reports the declared kind and keeps the source", () => {
    const result = readMermaid("sequenceDiagram\n  A->>B: ping", "  Login   flow  ")

    expect(result).toEqual({
      ok: true,
      value: {
        type: "mermaid",
        kind: "sequenceDiagram",
        title: "Login flow",
        source: "sequenceDiagram\n  A->>B: ping",
      },
    })
  })

  test.each([
    ["", "empty"],
    ["%%{init: {'securityLevel': 'loose'}}%%\nflowchart LR\n A-->B", "directive"],
    ["flowchart LR\n  click A call doSomething()", "click"],
    ["flowchart LR\n  A --> B\n  click A \"javascript:alert(1)\"", "script URL"],
    ["flowchart LR\n  A --> B\n  subgraph X<script>alert(1)</script>\n  end", "embedded script"],
    ["blocks\n  a b c", "unsupported type"],
  ])("refuses %s", (source) => {
    const result = readMermaid(source)

    expect(result.ok).toBe(false)
  })

  test("refuses a source that is too large", () => {
    const result = readMermaid(`flowchart LR\n${"  A --> B\n".repeat(MAX_MERMAID_CHARS / 10)}`)

    expect(result).toEqual({ ok: false, error: expect.stringContaining("characters") })
  })

  test("takes Mermaid's own title when the diagram declares one", () => {
    const result = readMermaid("gantt\n  title Phase 1 plan\n  dateFormat YYYY-MM-DD\n  section Build\n  Task :a1, 2026-01-01, 3d")

    expect(result).toMatchObject({ ok: true, value: { title: "Phase 1 plan" } })
  })

  test("takes the title comment the skills write", () => {
    const result = readMermaid("%% title: Registration flow\nflowchart TD\n  A --> B")

    expect(result).toMatchObject({ ok: true, value: { title: "Registration flow", kind: "flowchart" } })
  })

  test("ignores comments when deciding the kind", () => {
    const result = readMermaid("%% a comment\n\nflowchart TD\n  A --> B")

    expect(result).toMatchObject({ ok: true, value: { kind: "flowchart" } })
  })
})

describe("readChart", () => {
  const bar = JSON.stringify({
    title: { text: "Monthly spend" },
    tooltip: { trigger: "axis" },
    xAxis: { type: "category", data: ["Jan", "Feb"] },
    yAxis: { type: "value" },
    series: [{ type: "bar", data: [12, 18] }],
  })

  test("accepts a declarative bar chart", () => {
    const result = readChart(bar, "Monthly spend")

    expect(result.ok).toBe(true)
    expect(result.ok && result.value.option.series).toEqual([{ type: "bar", data: [12, 18] }])
  })

  test.each([
    ["not json", "valid JSON"],
    ["[]", "JSON object"],
    [JSON.stringify({ series: [{ type: "bar", data: [1] }], toolbox: {} }), "toolbox"],
    [JSON.stringify({ series: [] }), "at least one series"],
    [JSON.stringify({ series: [{ type: "line", data: [1] }, { type: "custom", data: [1] }] }), "supported"],
    [JSON.stringify({ series: [{ type: "bar", data: [1], formatter: "alert(1)" }] }), "formatter"],
    ['{"series":[{"type":"bar","data":[1]}],"color":{"__proto__":{"polluted":true}}}', "proto"],
    [JSON.stringify({ series: [{ type: "bar", data: [1], graphic: {} }] }), "graphic"],
    [JSON.stringify({ series: [{ type: "bar", data: [1] }], dataset: { source: [["a"], [1]] } }), "ok"],
  ])("refuses %s", (source, expected) => {
    const result = readChart(source)

    if (expected === "ok") {
      expect(result.ok).toBe(true)

      return
    }

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error.toLowerCase()).toContain(expected.toLowerCase())
  })

  test("refuses more points than the renderer will draw", () => {
    const result = readChart(
      JSON.stringify({ series: [{ type: "line", data: Array.from({ length: MAX_CHART_POINTS + 1 }, (_, i) => i) }] }),
    )

    expect(result).toEqual({ ok: false, error: expect.stringContaining("points") })
  })

  test("refuses more series than the renderer will draw", () => {
    const series = Array.from({ length: 25 }, () => ({ type: "line", data: [1] }))

    expect(readChart(JSON.stringify({ series }))).toEqual({
      ok: false,
      error: expect.stringContaining("series"),
    })
  })

  test("takes the chart heading as its title", () => {
    expect(readChart(bar, "Fallback")).toMatchObject({ ok: true, value: { title: "Monthly spend" } })
  })

  test("drops every prototype by round-tripping the accepted option", () => {
    const result = readChart(JSON.stringify({ series: [{ type: "bar", data: [1, 2] }] }))

    expect(result.ok).toBe(true)
    expect(Object.getPrototypeOf(result.ok ? result.value.option : {})).toBe(Object.prototype)
  })
})

describe("titles and filenames", () => {
  test("bounds and normalises a title", () => {
    expect(safeTitle("   ")).toBe("Visualization")
    expect(safeTitle("  Login\n  flow ")).toBe("Login flow")
    expect(safeTitle("x".repeat(120))).toHaveLength(80)
  })

  test("builds a safe filename for both platforms", () => {
    expect(visualizationFilename("Monthly Spend: Q1 2026", "svg")).toBe("monthly-spend-q1-2026.svg")
    expect(visualizationFilename("!!!", "png")).toBe("visualization.png")
  })
})
