# Stress and reliability — WP-R04

Branch `fix/OB-task-sdk-lifecycle`, base `origin/main@35f28a08`. Host Windows 10.0.26300 x64.
Captured 2026-11-22.

**Result: NOT RUN.** No cycle below was executed, and none is reported as passing.

| Scenario | Required cycles | Executed | State |
| --- | ---: | ---: | --- |
| Task creation and completion | 100 | 0 | NOT RUN |
| SDK initialization and disposal | 100 | 0 | NOT RUN |
| Subagent invocation and completion | 50 | 0 | NOT RUN |
| Concurrent SDK initialization | 50 | 0 | NOT RUN |
| Parent-child cancellation | 50 | 0 | NOT RUN |
| Duplicate event handling | 50 | 0 | NOT RUN |
| Provider failure and recovery | 50 | 0 | NOT RUN |
| Runtime restart and recovery | 20 | 0 | NOT RUN |

## Why they were not run

The branch still fails five mandatory SDK cases (see `SDK-LIFECYCLE.md`). Running 50–100-cycle loops over a subsystem
whose admission path is known to be wrong would produce numbers that cannot be interpreted: a duplicate `configure` per
cycle would be counted as a resource leak rather than as the open defect, and the run would consume several hours to
restate the same conclusion.

This is a prioritisation, not a pass. The moment the SDK fix lands, the loops are the next step:

1. `packages/core`: subagent invocation/completion × 50 against `TestLLM` — each cycle is ~5 s, so ~4 min.
2. `packages/sdk`: initialization/disposal × 100 and concurrent initialization × 50 — measure `configured`,
   `setups`, `cleanups` lengths per cycle; a cycle passes only when `cleanups == setups` at close.
3. Task creation/completion × 100 against the task store.
4. Crash/restart × 20 requires the harness blocked in WP-R03 (A11).

No paid provider calls were made, and no real-provider smoke test was attempted (no credentials were used).
