---
name: chart-generator
description: Use when the user asks for a chart, graph, plot or dashboard from numbers — bar, horizontal bar, line, area, pie, donut, scatter, bubble, stacked bar, heatmap, radar, funnel or gauge. Produces one validated ECharts JSON block that OpenBots renders inline with tooltips, export to SVG/PNG and safe declarative options.
---

# Chart Generator

Turn numbers the user supplied into a chart they can read, without inventing any of the numbers.

## What to return

One sentence naming the chart and its data source, then **exactly one** fenced block whose language is `echarts` and whose body is **valid JSON**:

````text
```echarts
{
  "title": { "text": "Monthly spend" },
  "tooltip": { "trigger": "axis" },
  "xAxis": { "type": "category", "data": ["Jan", "Feb", "Mar"] },
  "yAxis": { "type": "value" },
  "series": [{ "type": "bar", "name": "Spend", "data": [420, 380, 510] }]
}
```
````

Rules:

- JSON only: double quotes, no comments, no trailing commas, no JavaScript, no functions, no expressions.
- One chart per block. A dashboard is several blocks, each with its own title.
- Never restate the numbers as a table unless the user asked for one; the chart is the answer.

## The contract the renderer accepts

Top-level keys — anything else is refused rather than silently dropped:

`title`, `tooltip`, `legend`, `grid`, `xAxis`, `yAxis`, `series`, `dataset`, `color`, `visualMap`, `radar`, `polar`, `radiusAxis`, `angleAxis`, `singleAxis`, `aria`, `textStyle`, `animation`

`series[].type` — one of:

`bar`, `line`, `pie`, `scatter`, `effectScatter`, `radar`, `funnel`, `gauge`, `heatmap`, `graph`, `treemap`, `sunburst`, `boxplot`, `candlestick`, `themeRiver`, `map`, `pictorialBar`

Refused everywhere in the option: `toolbox`, `graphic`, `formatter`, `renderItem`, `dataView`, `restore`, `saveAsImage`, `function`, `__proto__`, `constructor`, `prototype`.

Limits: at most 24 series, at most 20,000 data points in total, at most 200,000 characters of JSON.

Never put a function, a formatter string that evaluates code, or an HTML string in the option — it will be rejected.

## Choose the chart

| The data | Series type and shape |
| --- | --- |
| categories compared | `bar` (vertical) or `bar` with `yAxis` category (horizontal) |
| values over time | `line`, `smooth: true` for trends |
| volume over time | `line` with `areaStyle: {}` |
| parts of one whole | `pie` (add `radius: ["45%", "70%"]` for a donut) |
| two measured values | `scatter`; `symbolSize` for a third value (bubble) |
| parts of a whole per period | `bar` with `stack: "total"` |
| intensity across two dimensions | `heatmap` with `visualMap` |
| several attributes per item | `radar` |
| stages that narrow | `funnel` |
| one value against a range | `gauge` |

`references/chart-types.md` has a working option for each type.

## Data integrity

- Use only numbers the user gave you, or numbers you read from a file and can cite.
- If the user did not give enough data, ask for the missing values, or — only when they explicitly asked for an example — generate values and label them: `"name": "Sample data (illustrative)"`, plus one sentence saying the numbers are illustrative.
- Never present sample values as measurements, and never estimate a series the user did not supply.
- Keep units in the axis name: `{ "type": "value", "name": "ms" }`.
- Match the length of category data and series data; a mismatch silently mislabels points.

## Readability

- Title states the metric and the period: `"p95 response time, last 7 days"`.
- `tooltip: { "trigger": "axis" }` for category charts, `"item"` for pie and scatter.
- Legends only when there is more than one series.
- Round axis labels; do not plot more than ~60 category ticks — aggregate instead.
- Do not set `color` unless the user asked for specific colours; the chart follows the app theme.
- For large series, prefer fewer points: aggregate to the resolution the question needs.

## When the chart is refused

OpenBots shows the validation error and keeps the JSON visible. Then remove the offending key or value and return one corrected block with a one-sentence explanation. If it is refused twice, return the data as a small table instead of retrying again.

## Examples

Stacked bar:

````text
```echarts
{
  "title": { "text": "Passed and failed tests by suite" },
  "tooltip": { "trigger": "axis" },
  "legend": {},
  "xAxis": { "type": "category", "data": ["core", "server", "app"] },
  "yAxis": { "type": "value" },
  "series": [
    { "type": "bar", "name": "passed", "stack": "total", "data": [84, 120, 65] },
    { "type": "bar", "name": "failed", "stack": "total", "data": [0, 2, 89] }
  ]
}
```
````

Line chart with two series:

````text
```echarts
{
  "title": { "text": "Response time, ms" },
  "tooltip": { "trigger": "axis" },
  "legend": {},
  "xAxis": { "type": "category", "data": ["Mon", "Tue", "Wed", "Thu"] },
  "yAxis": { "type": "value", "name": "ms" },
  "series": [
    { "type": "line", "name": "p50", "data": [120, 128, 119, 131] },
    { "type": "line", "name": "p95", "data": [410, 452, 398, 470] }
  ]
}
```
````

Donut:

````text
```echarts
{
  "title": { "text": "Failed versus passed tests" },
  "tooltip": { "trigger": "item" },
  "legend": {},
  "series": [
    {
      "type": "pie",
      "radius": ["45%", "70%"],
      "data": [
        { "name": "passed", "value": 269 },
        { "name": "failed", "value": 91 }
      ]
    }
  ]
}
```
````
