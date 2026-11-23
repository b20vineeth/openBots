# WP-F06 defect tracker — task, subagent and SDK lifecycle

Branch `fix/OB-task-sdk-lifecycle`, base `origin/main@645147e8`, worktree
`.worktrees/OB-task-sdk-lifecycle`. Fixed = the reproduction now passes; Open = confirmed, not fixed;
Blocked = cannot be exercised on this host.

## T-series

| ID | Sev | Defect | Root cause | Fix | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | P1 | `task-store.test.ts:564` — verification reports `not_run` for the build check | `beca0fbf` removed `npm test`/`bun test` from the build-command pattern without updating the test added in `871e812a`, which recorded only `bun test` | The verification task records `bun run build` beside `bun test` | 12 pass/1 fail → **23 pass/0 fail** across the two task suites | Fixed |
| T2 | P1 | Three `subagent-lifetime.test.ts` cases fail on `llm.requests()` = 8, expected 2 | The parent's run of the synthetic subagent notice now invokes the planning pipeline (4 analysis + 2 decomposition requests), retrying because the fixture's plain-text fallback is not planner JSON | None — the underlying question (should a synthetic notice be planned at all?) is a product decision | Instrumented request trace in the report §3.2 | Open |
| T3 | P1 | `instances.test.ts` › lazy instances: `configure` runs during plain session reads | A session read resolves the instance through the SDK route layer, not through `Session.get` | None | Trace `get=["first:alpha"]` before any instance service is used | Open |
| T4 | P1 | `instances.test.ts` › failed configuration: `configure` runs twice for one admission | The failed `LayerMap` build is retried on the next access instead of memoizing the failure | None | `["healthy","retry","retry"]` where `["healthy","retry"]` is required | Open |
| T5 | P2 | The remaining three SDK cases fail on the same trace (`first:alpha`/`second:alpha` present early) | Same as T3 | None | Log in the report §3.3 | Open |

## Carried forward

| ID | Item | Status |
| --- | --- | --- |
| F04 P1 | Packaged startup registration-name fix (uncommitted) | Unmerged; no packaged run here |
| F05 F1 | Browser production pane untested | Open |
| F04 P8 | `bun run check` (oxlint) allocator failure on this host | Open |
| F04 D20 | CI blocked by a billing annotation | Open |

## Verification summary

| Area | Result |
| --- | --- |
| Task verification units | 23 pass / 0 fail |
| Subagent lifetime | 0 pass / 3 fail |
| SDK instances | 3 pass / 5 fail (plus `instances-lifecycle` 1 pass) |
| Desktop workflow | Not run |
| Repetition/resource loops | Not run |
| Security suites | Not run |
| macOS | Not tested — no host |

## AG-series — WP-R04

States: **Verified** = executed and green on this host; **Partial** = the behaviour was exercised but a required
scenario or surface was not; **Open** = confirmed defect, not fixed; **Not executed** = planned and not run.

| ID | Issue | State | Evidence | Remaining work |
| --- | --- | --- | --- | --- |
| AG-01 | Incorrect task verification status | **Verified** | `check-build` consumes real build evidence; `task-store` + `task-lifecycle` 29/29; `verification.test.ts` 10/10 separates completed / not_run / failed / blocked | none |
| AG-02 | Unnecessary requirement analysis requests | **Fixed** | child sessions skip analysis (`RequirementPlugin`), runtime-written messages skip it (`internal-message.ts`); analysis requests on the subagent path 4 → 0 | none |
| AG-03 | Unnecessary task decomposition requests | **Fixed** | `PlanningPlugin` ignores internal messages; decomposition on the subagent path 2 → 0 | none |
| AG-04 | Subagent completion triggering parent planning | **Fixed** | same classifier; the parent still resumes on the notice in one call | none |
| AG-05 | Excessive AI provider requests | **Partial** | subagent workflow 8 → 2 measured; simple/complex user-request budgets not re-measured (T02/T03 not run) | measure T02/T03/T05–T07 |
| AG-06 | SDK configuration triggered prematurely | **Open** | `sessions.get/list/message.list/context/inbox.list` configure the instance; 4 of the 5 SDK failures | split `sessionLocationLayer` into access + provision (`SDK-LIFECYCLE.md` §4) |
| AG-07 | Duplicate SDK configuration attempts | **Open** | `configured` = `["healthy","retry","retry"]`; instrumentation shows two builds from `instances.ts:67` for one admission | memoize a failed build per key (`SDK-LIFECYCLE.md` §4.4) |
| AG-08 | SDK failure and retry lifecycle | **Open** | same trace; failed entry invalidated immediately, so the second acquisition re-runs `configure` | same as AG-07 |
| AG-09 | Parent-child execution state inconsistency | **Verified** | one synthetic notice, correct metadata, no duplicate after location eviction, cancelled child reported as cancelled; 3/3 | none |
| AG-10 | Task cancellation propagation | **Partial** | child cancellation verified through `jobs.cancel` (notice `state="cancelled"`, 2 requests); parent, tool, shutdown and backend cases not run | T09, backend shutdown |
| AG-11 | Task recovery after restart | **Not executed** | projections are restart-safe by construction; no crash harness (WP-R03 A11) | T21/T22 with real termination |
| AG-12 | Incomplete execution evidence | **Not executed** | evidence rows exist and the report is derived; no production run inspected | T23 end-to-end |
| AG-13 | Incomplete desktop integration verification | **Not executed** | no packaged build on this host (`prebuild` ENOENT, unsigned launcher) | T24 with a packaged build |
| AG-14 | Missing cross-platform verification | **Blocked** | no macOS or Linux host | run the suites on both |

### WP-R04 execution log

| Command (from the package directory) | Exit | Result |
| --- | --- | --- |
| `packages/core`: `bun test test/task-store.test.ts test/task-lifecycle.test.ts` | 0 | 29 pass, 0 fail, 2.12 s |
| `packages/core`: `bun test test/subagent-lifetime.test.ts` before the change | 1 | 0 pass, 3 fail (8 vs 2; 4 vs 2) |
| `packages/core`: `bun test test/subagent-lifetime.test.ts` after the change | 0 | 3 pass, 0 fail |
| `packages/sdk`: `bun test test/instances.test.ts test/instances-lifecycle.test.ts` | 1 | 1 pass, 5 fail |
| `packages/core`: 10-file regression run | 0 | 143 pass, 0 fail, 42.06 s |
| `packages/core`: `bun check --no-script -b` | 0 | 1,145 files, no type errors |
| `packages/server`: `bun check --no-script -b` with the middleware provision removed (reverted) | 1 | request-requirement errors across the handler tests — the refactor is out of scope |

No assertion was relaxed, no test was deleted, and both diagnostic patches (instance instrumentation, test-side request
printing) were reverted byte-for-byte.
