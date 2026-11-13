# ECharts option reference

Each block is a complete `echarts` payload. All of them satisfy the renderer's contract: allowlisted
top-level keys, a supported `series[].type`, JSON only.

## Vertical bar

```echarts
{
  "xAxis": { "type": "category", "data": ["Q1", "Q2", "Q3"] },
  "yAxis": { "type": "value" },
  "series": [{ "type": "bar", "data": [12, 18, 15] }]
}
```

## Horizontal bar

Move the category to `yAxis`:

```echarts
{
  "xAxis": { "type": "value" },
  "yAxis": { "type": "category", "data": ["core", "server", "app"] },
  "series": [{ "type": "bar", "data": [84, 120, 65] }]
}
```

## Stacked bar

```echarts
{
  "tooltip": { "trigger": "axis" },
  "legend": {},
  "xAxis": { "type": "category", "data": ["Mon", "Tue"] },
  "yAxis": { "type": "value" },
  "series": [
    { "type": "bar", "name": "read", "stack": "io", "data": [4, 6] },
    { "type": "bar", "name": "write", "stack": "io", "data": [2, 3] }
  ]
}
```

## Line and area

```echarts
{
  "tooltip": { "trigger": "axis" },
  "xAxis": { "type": "category", "data": ["1", "2", "3", "4"] },
  "yAxis": { "type": "value" },
  "series": [
    { "type": "line", "name": "p50", "smooth": true, "data": [12, 13, 12, 14] },
    { "type": "line", "name": "requests", "areaStyle": {}, "data": [80, 92, 74, 101] }
  ]
}
```

## Pie and donut

```echarts
{
  "tooltip": { "trigger": "item" },
  "legend": {},
  "series": [
    {
      "type": "pie",
      "radius": ["45%", "70%"],
      "data": [
        { "name": "passed", "value": 269 },
        { "name": "failed", "value": 91 },
        { "name": "skipped", "value": 76 }
      ]
    }
  ]
}
```

## Scatter

```echarts
{
  "tooltip": { "trigger": "item" },
  "xAxis": { "type": "value", "name": "build minutes" },
  "yAxis": { "type": "value", "name": "p95 ms" },
  "series": [{ "type": "scatter", "data": [[12, 410], [18, 452], [9, 398]] }]
}
```

## Bubble

Third value sizes the symbol:

```echarts
{
  "tooltip": { "trigger": "item" },
  "xAxis": { "type": "value" },
  "yAxis": { "type": "value" },
  "series": [
    {
      "type": "scatter",
      "symbolSize": 6,
      "data": [[12, 410, 40], [18, 452, 90], [9, 398, 20]]
    }
  ]
}
```

`symbolSize` as a number is fixed; a per-point size needs `symbolSize` on the point, which the
renderer does not accept as a function, so encode the third value with `visualMap` instead:

```echarts
{
  "tooltip": { "trigger": "item" },
  "visualMap": { "min": 0, "max": 100, "dimension": 2, "inRange": { "symbolSize": [6, 30] } },
  "xAxis": { "type": "value" },
  "yAxis": { "type": "value" },
  "series": [{ "type": "scatter", "data": [[12, 410, 40], [18, 452, 90]] }]
}
```

## Heatmap

`data` is `[xIndex, yIndex, value]`:

```echarts
{
  "tooltip": { "trigger": "item" },
  "xAxis": { "type": "category", "data": ["Mon", "Tue", "Wed"] },
  "yAxis": { "type": "category", "data": ["00-06", "06-12", "12-18"] },
  "visualMap": { "min": 0, "max": 10, "calculable": true },
  "series": [
    {
      "type": "heatmap",
      "data": [[0, 0, 2], [1, 0, 5], [2, 0, 9], [0, 1, 4], [1, 1, 7], [2, 1, 3]]
    }
  ]
}
```

## Radar

```echarts
{
  "tooltip": {},
  "radar": { "indicator": [{ "name": "speed", "max": 10 }, { "name": "safety", "max": 10 }] },
  "series": [
    {
      "type": "radar",
      "data": [{ "name": "driver A", "value": [7, 8] }, { "name": "driver B", "value": [9, 6] }]
    }
  ]
}
```

## Funnel

```echarts
{
  "tooltip": { "trigger": "item" },
  "legend": {},
  "series": [
    {
      "type": "funnel",
      "data": [
        { "name": "visited", "value": 1000 },
        { "name": "signed up", "value": 320 },
        { "name": "activated", "value": 140 }
      ]
    }
  ]
}
```

## Gauge

```echarts
{
  "series": [
    { "type": "gauge", "min": 0, "max": 100, "detail": { "valueAnimation": true }, "data": [{ "name": "coverage", "value": 62 }] }
  ]
}
```

## Combination chart

Different series types share the axes:

```echarts
{
  "tooltip": { "trigger": "axis" },
  "legend": {},
  "xAxis": { "type": "category", "data": ["Jan", "Feb", "Mar"] },
  "yAxis": [
    { "type": "value", "name": "requests" },
    { "type": "value", "name": "ms" }
  ],
  "series": [
    { "type": "bar", "name": "requests", "data": [1200, 1500, 1400] },
    { "type": "line", "name": "p95", "yAxisIndex": 1, "data": [410, 452, 398] }
  ]
}
```

## Axis options worth knowing

- `type`: `"category"`, `"value"`, `"time"`, `"log"`.
- `name`, `nameLocation: "middle"`, `nameGap` for the unit.
- `boundaryGap: false` for a line against categories.
- `min`, `max`, `interval` to fix the scale.
- `dataZoom` is not an allowlisted top-level key; for long series, aggregate the data instead.
