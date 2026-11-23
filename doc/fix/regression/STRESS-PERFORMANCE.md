# WP-R11 Stress and Performance

## Executed measurements

| Measurement | Command | Result |
| --- | --- | --- |
| Capability selection over a 1,000-capability catalog | `packages/core`: `bun test test/capability-selection.test.ts -t "stays responsive over a large catalog"` | 25 concurrent selections complete well under the 1,000 ms bound (test logs the elapsed time); repeated selection of the same task returns the cached object. **PASS** |
| Full core suite wall time (partial) | `packages/core`: `bun run test` | did not reach a final summary inside the run window; log grew past 1.6 MB with 164 recorded failures (see `TEST-RESULTS.md`) |

No memory-growth, iteration-count or throughput numbers are reported because the soak runs were not
executed. Reporting planned counts as executed would be false.

## Not executed

| Required soak / stress item | Status |
| --- | --- |
| 1,550-iteration lifecycle target | **NOT TESTED** |
| 8-hour soak | **NOT TESTED** |
| Repeated task creation and cancellation | **NOT TESTED** |
| Queue pause/resume under load | **NOT TESTED** |
| Concurrent independent conversations | **NOT TESTED** |
| Long-running tool execution | **NOT TESTED** |
| Repeated project switching | **NOT TESTED** |
| Browser tab creation and cleanup | **NOT TESTED** |
| Agent failure and retry storms | **NOT TESTED** |
| Extension activation/deactivation cycling | **NOT TESTED** |
| Process kill and restart under load | **NOT TESTED** |
| Checkpoint recovery under load | **NOT TESTED** |
| Memory growth / resource cleanup | **NOT TESTED** |
| Large multi-module Java project indexing | **NOT TESTED** |
| Startup performance | **NOT TESTED** (a `bench:startup` script exists and was not run) |

## Why

The pass was time-boxed to reproduction and repair on one Windows host; no soak window was authorized or
available, and the core suite itself did not finish. A soak result cannot be produced retroactively.
This gate is **BLOCKED**, not passed.
