# WP-R11 — performance report

## Result: NOT MEASURED

No cold/warm startup benchmark, long-chat render benchmark, model-selector timing, indexing benchmark, artifact
generation timing or memory/CPU profile was executed in this pass. No performance regression or improvement is
claimed.

## What was observed (not a benchmark)

| Observation | Value | Source |
|---|---|---|
| Production desktop build duration | approximately 12 s | electron-vite build output in this pass |
| Root `bun run check` wall time | 21.2 s (26/34 cached) | root check output |
| Composer/timeline unit run | 3.04 s for 182 tests | `packages/app` test output |
| Production lifecycle suite | 27.6 s for 2 tests | Playwright output |
| Production plan suite | 39.8 s for 10 tests | Playwright output |
| Production File Activity suite | 26.1 s for 5 tests | Playwright output |
| Production browser-app suite | 13.3 s for 4 tests | Playwright output |

These durations include process startup, fixture setup and Playwright overhead; they are not user-perceived
performance measurements.

## Required before a performance decision

- Cold and warm application startup, measured from process launch to interactive shell.
- Project open, conversation open, long-chat scroll/render, model-selector open, settings navigation.
- Browser startup, screenshot capture, code search, incremental indexing, knowledge retrieval, artifact
  generation, scheduler execution and shutdown.
- Peak RSS, CPU, process count, database/cache size and disk growth for each scenario.
- A same-host comparison against the prior baseline with identical fixtures.

Until those exist, performance remains an open P0 gate, not a pass.
