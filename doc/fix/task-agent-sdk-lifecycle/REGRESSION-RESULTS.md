# Regression results — WP-R04

Branch `fix/OB-task-sdk-lifecycle`, base `origin/main@35f28a08`. Host Windows 10.0.26300 x64, Bun 1.4.4.
Captured 2026-11-22. Every command was run from the package directory named in the row.

## 1. The nine baseline failures, reconciled

| # | Test | Baseline on `35f28a08` | Now | State |
| --- | --- | --- | --- | --- |
| 1 | `core/test/task-store.test.ts` verification case | passes (fixed by WP-F06's fixture) | passes | **Verified** |
| 2–4 | `core/test/subagent-lifetime.test.ts` (3 cases) | **3 fail** — 8 vs 2 requests, 4 vs 2 for cancellation | **3 pass** | **Fixed** |
| 5–9 | `sdk/test/instances.test.ts` (5 cases) | **5 fail** — configuration trace | still fail | **Open** |

`task-store.test.ts` and `task-lifecycle.test.ts` together: **29 pass, 0 fail, 2.12 s**.

## 2. Commands, exit codes and durations

| Command | Exit | Result | Duration |
| --- | --- | --- | --- |
| `packages/core`: `bun test test/task-store.test.ts test/task-lifecycle.test.ts` | 0 | 29 pass, 0 fail | 2.12 s |
| `packages/core`: `bun test test/subagent-lifetime.test.ts` (before) | 1 | 0 pass, 3 fail | 16.8 s |
| `packages/core`: `bun test test/subagent-lifetime.test.ts` (after) | 0 | **3 pass, 0 fail** | 15.1 s |
| `packages/sdk`: `bun test test/instances.test.ts test/instances-lifecycle.test.ts` | 1 | 1 pass, 5 fail | 23.4 s |
| `packages/core`: 10-file regression run (below) | 0 | **143 pass, 0 fail** | 42.06 s |
| `packages/core`: `bun check --no-script -b` | 0 | no type errors, 1,145 files | 2.72 s |

Regression run: `bun test test/subagent-lifetime.test.ts test/requirement.test.ts test/requirement-analysis.test.ts
test/requirement-gate.test.ts test/requirement-restart.test.ts test/plugin-planning-scheduler.test.ts
test/session-prompt.test.ts test/tool-subagent.test.ts test/task-lifecycle.test.ts test/task-store.test.ts`.

## 3. Mandatory scenarios (T01–T25)

| ID | Scenario | State |
| --- | --- | --- |
| T01 | All nine original baseline failures | **4 of 9 pass** (1 task + 3 subagent); 5 SDK cases open |
| T02 | Simple request without unnecessary decomposition | NOT RUN in this pass |
| T03 | Complex request with appropriate decomposition | NOT RUN |
| T04 | Parent with one subagent | **PASS** (`subagent-lifetime`, completed cases) |
| T05 | Parent with multiple subagents | NOT RUN |
| T06 | Parallel independent subagents | NOT RUN |
| T07 | Sequential dependent subagents | NOT RUN |
| T08 | Subagent execution failure | NOT RUN |
| T09 | Parent cancellation | NOT RUN |
| T10 | Child cancellation | **PASS** (`subagent-lifetime` cancelled case: one notice, `state="cancelled"`) |
| T11 | Duplicate completion event | NOT RUN |
| T12 | Delayed completion event | NOT RUN |
| T13 | SDK concurrent initialization | **FAIL** (part of the five open cases) |
| T14 | SDK configuration failure | **FAIL** |
| T15 | SDK explicit retry | **FAIL** |
| T16 | Read-only session retrieval | **FAIL** |
| T17 | Provider fallback | NOT RUN |
| T18 | Manual model selection | NOT RUN |
| T19 | Project isolation | NOT RUN |
| T20 | Credential isolation | NOT RUN |
| T21 | Backend crash recovery | NOT RUN |
| T22 | Application restart | NOT RUN |
| T23 | Task verification evidence | **PASS** at unit level (`verification.test.ts`, `task-store.test.ts`) |
| T24 | Production desktop integration | NOT RUN — no packaged build on this host |
| T25 | Full relevant regression suite | **PARTIAL** — the 10-file core regression is green; the SDK suite is red |

## 4. Comparison with the WP-R01/R02/R03 baseline

No new failure was introduced by this pass. The two files changed are `plugin/planning.ts` and `plugin/requirement.ts`
plus one new module; the 10 suites that cover them are green, and the SDK failures are identical to the baseline before
the change (verified by running the SDK suite on the unmodified tree first). Nothing is classified as pre-existing
without that comparison.
