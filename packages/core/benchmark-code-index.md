# Code index benchmark

Generated 2026-11-06T00:32:03.870Z by `bun run benchmark:code-index` from `packages/core`.
Warm-up passes are discarded; each row aggregates three measured runs.

## Environment

- platform: win32
- arch: x64
- os: Windows_NT 10.0.26300
- bun: 1.4.4
- node: 26.3.0
- cpu: 13th Gen Intel(R) Core(TM) i7-1355U
- cores: 12
- totalMemoryBytes: 16876888064
- repository: openbots packages/core/src
- runs: 3
- grammar initialization: 69.9 ms

## Latency (milliseconds)

| Fixture | Kind | Files | Symbols | Cold median / p95 | Warm median / p95 | Incremental median / p95 | Search median / p95 | References median / p95 | Database KB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| small | synthetic | 26 | 67 | 75.8 / 131.3 | 19.4 / 31.9 | 7.1 / 9.2 | 2.4 / 2.5 | 4.4 / 4.4 | 388 |
| medium | synthetic | 501 | 1335 | 1526.8 / 1617.1 | 243.9 / 263.6 | 7.7 / 10 | 3.4 / 4.2 | 25.8 / 27.4 | 1400 |
| large | synthetic | 2001 | 5335 | 5841.3 / 5969.7 | 900.4 / 946.3 | 8.1 / 8.6 | 6.2 / 6.3 | 173.8 / 180.8 | 4516 |
| repository | repository | 513 | 9783 | 9370 / 9716.3 | 252.9 / 400.2 | 29.1 / 49.9 | 11.7 / 14.8 | 72.2 / 84.8 | 11708 |

## Range (milliseconds)

| Fixture | Cold min-max | Warm min-max | Incremental min-max | Search min-max | References min-max |
| --- | --- | --- | --- | --- | --- |
| small | 67.6-131.3 | 18.6-31.9 | 6.8-9.2 | 2.1-2.5 | 3.4-4.4 |
| medium | 1437.9-1617.1 | 229.5-263.6 | 7.2-10 | 3.2-4.2 | 25.3-27.4 |
| large | 5838.9-5969.7 | 889.4-946.3 | 5.8-8.6 | 6-6.3 | 165.9-180.8 |
| repository | 9345-9716.3 | 246.8-400.2 | 28.3-49.9 | 8.9-14.8 | 55.8-84.8 |

## Regressions

No metric exceeded the documented baseline by 25%.

Baseline values are the single-run medians documented on 2026-11-05. Run on an idle machine: absolute values are not comparable across hardware, but a regression larger than the threshold warrants investigation.