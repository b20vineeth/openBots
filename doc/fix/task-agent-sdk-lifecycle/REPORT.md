# WP-F06 — Task execution, subagent and SDK instance lifecycle stabilization

**Status: audit and reproduction complete for all nine reported failures; one fixed. WP-F06 is NOT
complete** — the subagent and SDK instance clusters are diagnosed but unfixed, and none of the
desktop, resource-loop or security verification in §15–§17 was performed. Nothing committed,
pushed or merged.

| Item | Value |
| --- | --- |
| Repository | `openbots-dev` (`b20vineeth/openbots-dev`) |
| Worktree | `.worktrees/OB-task-sdk-lifecycle` (main checkout and the F03–F05 worktrees untouched) |
| Branch | `fix/OB-task-sdk-lifecycle`, created from `origin/main` |
| HEAD | `645147e8` (`origin/main` after `git fetch`, no newer commits) |
| Host | Windows 11, Bun 1.4.4 |

## 1. Repository audit

- The nine reported failures all reproduce on unmodified `origin/main@645147e8` in a clean worktree,
  so none of them is caused by this pass or by another worktree's uncommitted work.
- Relevant merged work: `0e2bde9d` *persist automatic todo plans and execution states*,
  `7614ca35` *verify task plans against requirements and evidence*, `8a98beb8` *wire recovery and
  correction into the task API and UI*, `beca0fbf` *wire build verification into agents and task
  evidence*, `5987a4ab` *switch routed models after a safe provider failure*.
- No task/subagent/SDK work package is outstanding on `main`. WP-F04's packaged-startup fix and WP-F03's
  approval-lifecycle fix are still uncommitted in their own worktrees; neither touches these clusters.

## 2. Reported failures — reproduction

| # | Test | Reported symptom | Reproduced |
| --- | --- | --- | --- |
| 1 | `packages/core/test/task-store.test.ts:564` | verification reports `not_run` while execution evidence exists | Yes: `expect(statusOf("check-build")).toBe("passed")` received `"not_run"` (12 pass / 1 fail) |
| 2–4 | `packages/core/test/subagent-lifetime.test.ts` (3 cases) | subagent lifetime timeouts | Yes: 3 fail / 0 pass, each failing on the request count (2 expected, 8 recorded) after ~5–6 s |
| 5–9 | `packages/sdk/test/instances.test.ts` (5 cases) | SDK instance lifecycle failures | Yes: 3 pass / 5 fail, each on the `configured` trace |

Commands and exit codes are recorded in §9.

## 3. Confirmed root causes

### 3.1 Task verification (fixed)

`7614ca35` added `check-build` to the verification report; the build check originally read

```
/\b(build|compile|typecheck|tsc|lint|bun run check|npm test|bun test)\b/i
```

so a recorded test run also satisfied the build check. `beca0fbf` deliberately narrowed it to real
build/compile/typecheck commands — a test run is no longer proof that the project compiles — but did
not update `task-store.test.ts`, which had been added in `871e812a` against the wider pattern. The
test records only `command: bun test` and `e2e_test` evidence, so the build check correctly reports
`not_run`, the report becomes `blocked` instead of `verified`, and the assertion fails.

This is a **stale test, not a product regression**: the product's own
`packages/core/test/verification.test.ts` asserts the current behaviour explicitly
(*never counts evidence that did not run as a passing build or test*), and passes 10/10.

Fix: the verification task now records the build command it ran (`bun run build`) beside the test
evidence, which is what the report is meant to consume. No production code changed, and no assertion
was relaxed — the report still requires real build evidence to claim `verified`.

### 3.2 Subagent lifetime (diagnosed, not fixed)

Instrumenting the first case shows where the eight requests come from:

| Requests | Caller |
| --- | --- |
| 4 | requirement analysis ("You are analysing one software request…") |
| 2 | task decomposition ("You are decomposing one software request…") |
| 1 | the child's own prompt (`Review the fixture`) |
| 1 | the parent's run of the subagent completion notice |

The subagent lifecycle itself is correct: exactly one synthetic notice reaches the parent, with the
expected metadata, and the child completes through the job. The extra six requests are the automatic
planning pipeline running for the **synthetic subagent notice**, and retrying when the fixture's
fallback model answers with plain text instead of the planner's JSON. Two observations follow:

- The observer/subscription/cancellation machinery the brief suspects is *not* the cause; the
  failure is a changed cost model (planning is now part of a parent run) that the test's
  `toHaveLength(2)` invariant predates.
- Planning a completion notice is questionable in its own right: a subagent finishing is not a new
  user request, and planning it adds tasks to the checklist for a notice the user never wrote. That
  is a product question for the automatic ToDo work in §5 of the brief, not a subagent bug, and it
  is not changed here.

Consequence: the three tests cannot pass without deciding that question (skip planning for synthetic
messages) or re-scoping their assertion from "two requests in total" to "one request per role".
Changing the assertion without settling the product question would hide a real cost increase, so it
was left alone.

### 3.3 SDK instance lifecycle (diagnosed, not fixed)

Two distinct defects, both visible in the traces:

1. **Instances are acquired eagerly by a read.** `sessions.get({ sessionID })` alone runs
   `configure("alpha")`; the test expects configuration only from instance-scoped services
   (`permission.list`, `session.form.list`). The same happens on `sessions.list`, `message.list`,
   `sessions.context` and `sessions.inbox.list`. Instrumented trace: `get=["first:alpha"]`,
   unchanged through `inbox`, then `second:alpha` on the second host's `get`.
2. **A failed configuration is attempted twice.** For a `configure` that throws once, the recorded
   trace after the failed prompt is `["healthy","retry","retry"]` where the test expects
   `["healthy","retry"]`: the failure path builds the instance layer a second time, so the host's
   configuration callback runs twice for one logical admission.

Neither is fixed. The first needs the session read path to stop resolving `Instance.Service` (the
read is served through the SDK's per-session route layer, not through `Session.get` in
`packages/core/src/session/session.ts`); the second needs the `LayerMap` build in
`packages/sdk/src/internal/instances.ts` to memoize a failed attempt instead of rebuilding on the
next access. Both change instance ownership semantics, which the brief requires to stay compatible
with the Extension SDK, so they should be reviewed before landing.

## 4. Changed files

| File | Change |
| --- | --- |
| `packages/core/test/task-store.test.ts` | the verification task records `bun run build` beside `bun test` and the e2e result |

Only this file is modified. The subagent and SDK tests were instrumented temporarily for diagnosis
and restored byte-for-byte.

## 5. Task lifecycle architecture (as shipped)

- Durable events → projections: `session_task_plan`, `session_task`, `session_task_edge`,
  `session_task_evidence` (`packages/core/src/session/sql.ts`), written by `TaskStore`
  (`task-store.ts`, 705 lines) through `TaskScheduler` transitions.
- States in use: `pending`, `ready`, `running`, `completed`, `failed`, `cancelled`, `interrupted`,
  `skipped`; transitions are validated by the projector/scheduler, not by the caller.
- Verification is a pure function (`verification.ts`) over the plan, the task states and durable
  evidence rows, so a restart recomputes exactly what ran; `check-tests`, `check-build`,
  `check-security` and per-requirement checks are derived, and a completion claim never enters.
- Dependency handling is the existing plan DAG (`session_task_edge`), with `ready` gating in the
  scheduler; there is no separate workflow engine, which matches the brief's constraint.

## 6. Subagent lifecycle architecture (as shipped)

`tool/plugin/subagent.ts` creates or continues a child session, `Job` tracks the background run,
`session/subagent-job.ts` registers one completion observer per job generation, and
`session/subagent-completion.ts` delivers exactly one synthetic notice to the parent with
`metadata.source = "subagent"`. The observer outlives the launching plugin by design.

## 7. SDK instance lifecycle (as shipped)

`packages/sdk/src/internal/instances.ts` builds a `LayerMap` keyed by `(instance key, canonical
location)`; `configure` runs inside the instance's scope, plugin setup failures and duplicate plugin
IDs die the layer so the host reports them, and a failed lookup invalidates its own entry. The
eager-acquisition and double-configure defects in §3.3 are in this path.

## 8. Agent routing and provider fallback

Not exercised in this pass beyond the tests that already run in the reproduced suites. `5987a4ab`
(switch routed models after a safe provider failure) is the merged behaviour; no evidence was
collected here for TASK-27, and nothing was changed.

## 9. Test results

| Command | Result |
| --- | --- |
| `bun test test/task-store.test.ts` (before) | 12 pass, **1 fail**, exit 1 |
| `bun test test/task-store.test.ts test/verification.test.ts` (after) | **23 pass, 0 fail**, 1.07 s, exit 0 |
| `bun test test/verification.test.ts` | 10 pass, 0 fail, exit 0 |
| `bun test test/subagent-lifetime.test.ts` | **0 pass, 3 fail**, exit 1 |
| `bun test test/instances-lifecycle.test.ts` | 1 pass, 0 fail, exit 0 |
| `bun test test/instances.test.ts test/instances-effect.test.ts` | 3 pass, **5 fail**, exit 1 |

Not run: `bun run check` (oxlint allocator failure on this host, WP-F04 P8), `bun run test:security`,
`bun run verify:local --all`, the 440-test scope re-run, Electron desktop suites, and the 100×/100×/
50× repetition loops of §16 — all blocked by the unfixed clusters, absent packaged artifacts or host
limits. CI is still blocked by the billing annotation.

## 10. Resource utilisation

**Not measured.** No cycle loops were run, so no task/SDK/subagent/listener/process/memory figures
exist for this pass. The SDK defects in §3.3 are exactly what such loops would need to be green
first, since a failed configuration currently runs the host callback twice.

## 11. Real desktop verification

**Not performed.** No multi-step workflow (analysis → plan → subagent → edit → build → test →
self-review → report) was executed in the packaged or development application, no execution IDs were
captured and no desktop screenshots exist for this work package.

## 12. Security verification

Not re-verified in this pass. The reproduced suites do exercise project-scoped authorization in
`instances.test.ts` (*qualifies application keys by workspace and reselects a moved Session*, pass),
but TASK-29/30/35, sandbox restrictions, approval requirements and audit logging were not tested
here and nothing is claimed for them.

## 13. BR matrix

| ID | Status |
| --- | --- |
| TASK-01…TASK-14 (plan generation, sequencing, dependencies, pause/resume, retry, cancel, evidence persistence, false completion, duplicate prevention, parent-child sync) | Not verified in this pass (`task-store.test.ts` and `verification.test.ts` cover parts: 23 pass) |
| TASK-12 (prevent false completion) | Covered at unit level by `verification.test.ts`; not verified end to end |
| TASK-13 (duplicate execution prevention) | **Not verified** — §3.3 shows a duplicate configuration attempt |
| TASK-15…TASK-20 (subagent lifecycle) | **Failing** (3 tests) — §3.2 |
| TASK-21…TASK-26 (SDK lifecycle) | **Failing** (5 tests) — §3.3 |
| TASK-27 (provider fallback without duplicate effects) | Not verified |
| TASK-28…TASK-35 (recovery, isolation, replay, credentials) | Not verified |

## 14. Remaining blockers

1. Decide whether automatic planning should run for synthetic subagent notices, then repair the
   three subagent tests (`subagent-lifetime.test.ts`).
2. Fix eager instance acquisition on session reads and double configuration on failure in
   `packages/sdk/src/internal/instances.ts` and the SDK session read path.
3. Build a packaged or development desktop run for the §15 workflow and capture evidence.
4. Run the repetition and resource loops of §16 once the above are green.
5. Host toolchain limits (`bun run check`), CI billing annotation, no macOS host.

## 15. Release readiness decision

**Not ready.** One of nine reported failures is fixed and verified; six (three subagent, three of the
five SDK cases) are diagnosed to concrete causes but unfixed, and two SDK cases remain undiagnosed
beyond the shared eager-acquisition trace. Task verification is the only area that can be signed
off, and only at unit level.

Companion: `doc/fix/task-agent-sdk-lifecycle/DEFECT-TRACKER.md` and the appended section in
`doc/p0/CONSOLIDATED-DEFECT-TRACKER.md`.

## 16. WP-R04 pass (2026-11-22)

Re-verified this work package on branch `fix/OB-task-sdk-lifecycle`, fast-forwarded to `origin/main@35f28a08` (the
previously reported `f98c8989` was already an ancestor of `main`, so it was no longer a HEAD). The branch had no unique
commits before this pass.

**Resolved and verified:** the subagent completion notice is now classified as an internal runtime event
(`packages/core/src/plugin/internal-message.ts`), so neither requirement analysis nor task decomposition runs for it;
`RequirementPlugin` also skips child sessions, because a delegated task is not a user request. The three
`subagent-lifetime` cases go from 0/3 to **3/3**, and the parent's workflow drops from **8 provider requests to 2**
(4 to 2 for a cancelled child). Ten surrounding suites are green (**143 pass, 0 fail**), and Core typechecks clean.

**Still open:** the five SDK instance-lifecycle cases. `sessionLocationLayer` provisions instance services for every
session route, so plain reads configure the project's instance; and because `LayerMap` does not memoize failures, the
middleware's acquisition plus Core's own acquisition configure twice for one failed admission. Removing the provision
breaks the request-scoped requirement typing the server is built on, so the fix is a middleware split, designed but not
landed (`SDK-LIFECYCLE.md`).

**Not executed:** desktop integration (no packaged build), crash recovery (WP-R03 A11), the stress loops, and macOS or
Linux. Verdict: **BLOCKED**; see `READINESS.md`.
