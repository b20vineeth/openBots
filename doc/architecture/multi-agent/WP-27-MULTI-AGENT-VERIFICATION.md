# WP-27 verification: parallel multi-agent orchestration

WP-27J verifies the orchestration WP-27B–I built: decomposition, dependency ordering, bounded
concurrency, isolated workspaces, aggregated results, cancellation and recovery. This is the
evidence record and the acceptance assessment for the phase as a whole.

Every number below was measured on this workstation, not estimated:

| | |
|---|---|
| OS | Windows 10.0.26300, x64 |
| CPUs | 12 |
| Memory | 15.7 GiB |
| Runtime | Bun 1.4.4 |
| Commit under test | `a3a9bb3b` plus the WP-27J changes in this commit |

## 1. Defects found and fixed

Two decomposition defects surfaced as soon as the WP-27J scenarios were replayed through the
planner. Both are fixed in `packages/core/src/session/planner.ts`.

**A request that put one verb over a comma list became one task.** The scenario-1 request
("Analyze authentication security, database performance, UI architecture, and unit test
coverage.") produced a single investigation, so four independent pieces of work were serialized
inside one agent. A clause now splits at commas when the following segment is a plain noun phrase
and the leading verb carries over ("Analyze database performance"), while a segment that continues
the clause (`which the cookie code touches`, `for the retry path`) keeps it whole.

**A chain with elided subjects produced no dependencies.** "Investigate an authentication defect,
implement the fix, and run tests." yielded three tasks with zero edges, so the fix could start
before the investigation it depends on and the tests could run before the fix existed. A task that
names nothing of its own now waits for the nearest earlier task its kind of work follows from:
implementation after investigation/review, verification and documentation after
implementation/investigation. Tasks that name their own subject stay independent, which is what
keeps the mixed scenario (independent analysis beside a chain) unblocked.

## 2. Scenario results

Run with `bun test` from `packages/core` unless stated otherwise.

| # | Scenario | Result | Evidence |
|---|---|---|---|
| 1 | Independent analysis | Verified, plus the decomposition fix | `planner.test.ts` (list of objects → 4 independent investigation tasks); `multi-agent-plan.test.ts` "runs independent tasks at the low-memory limit and consolidates one answer": 4 child sessions, 2 running and 2 queued, all completed, one report with no unresolved items |
| 2 | Dependency ordering | Verified, plus the dependency fix | `planner.test.ts` "carries an unnamed subject forward as a dependency chain" (`[], [task-1], [task-2]`); integration test asserts `fix.startedAt ≥ investigate.completedAt` and `tests.startedAt ≥ fix.completedAt` from real scheduler timestamps |
| 3 | Mixed dependencies | Verified | `planner.test.ts` "does not block independent tasks in a mixed plan"; integration test asserts the unrelated analysis started before the chain finished |
| 4 | Parallel file modifications | Verified by suite, not repeated here | `workspace-gate.test.ts`, `task-scheduler-workspace.test.ts` (exclusive writer hold, readers overlap, queued writers in arrival order, user's uncommitted file untouched) |
| 5 | Resource limits | Verified on a pinned 4 GiB machine | Integration test pins 4 GiB / 4 CPUs → `machineLimit 2`, 2 active + 2 queued; `benchmark:orchestration` constrained row; `benchmark:concurrency` below |
| 6 | Failure isolation | Verified | Integration test: one agent fails, its dependent is `skipped`, the unrelated agent completes, `run.report.outcome === "partial"`, the failure stays in the entry's `error` and in `unresolved` |
| 7 | Cancellation | Verified | Integration test: one running and one queued agent cancelled, the other two complete, governor `active`/`queued` empty and no workspace hold left |
| 8 | Permission enforcement | Verified by suite | `permission.test.ts`, `permission-boundary.test.ts`, `permission-regression.test.ts`, `tool-subagent.test.ts`, `subagent-lifetime.test.ts` — 144 pass. Planning never grants permission: it filters agents by their own ruleset and by `subagent <agent-id>` on the primary, and every tool call still goes through the existing permission path |
| 9 | Provider compatibility | Partially verified | `planner.test.ts` selects agents by configured models without naming a provider, and plans for an agent with no model at all. No real provider was exercised: the integration tests script the agent turn, so provider-specific tool-calling differences are **not** verified here |
| 10 | Windows and macOS | Windows verified, macOS **not** verified | Every command above ran on Windows. Workspace-key folding (`WorkspaceGate.key`) lowercases on `win32`/`darwin` and `worktree.test.ts` passes, but no macOS host was available, so macOS process execution, cancellation and worktree behaviour remain unverified |

## 3. Test runs

| Suite | Result |
|---|---|
| WP-27 core surface: `task-scheduler{,-session,-workspace,-lifecycle,-exchange}`, `plan-summary`, `planner`, `plugin/planning`, `workspace-gate`, `concurrency`, `worktree`, `task-context`, `task-lifecycle`, `multi-agent-plan` | 157 pass, 0 fail |
| Permission and subagent regression: `permission`, `permission-boundary`, `permission-regression`, `tool-subagent`, `subagent-lifetime` | 144 pass, 0 fail |
| `planner.test.ts` alone (after the two fixes) | 16 pass, 0 fail |

The integration suite `packages/core/test/multi-agent-plan.test.ts` runs a plan through real
`Session` and `Job` records, the real `WorkspaceGate` and the real `Concurrency` governor. Only the
agent turn itself is scripted — the seam a model provider sits behind — which is what makes the
capacity and ordering assertions deterministic. The real turn path is covered by
`session-execution.test.ts` (queued subagents, the primary session never queued, cancel while
queued) and `tool-subagent.test.ts`.

## 4. Benchmark: what orchestration costs and what it buys

`bun run benchmark:orchestration` from `packages/core`. Eight independent tasks, a simulated agent
turn of a fixed 250 ms, three repeats per mode, median wall time. The plan runs through the real
scheduler, gate and governor; only the turn is simulated, so these are coordination times.

```
tasks 8 · simulated turn 250 ms · repeats 3 · median wall

mode            slots  work    ideal    wall   overhead  /task   peak  queued  done  failed  heap
single-agent        1   2000    2000    2030        62      8     1       6     8       0   2.1 MiB
parallel            8   2000     250     263        13      2     8       0     8       0   0.2 MiB
constrained         2   2000    1000    1011        13      2     2       5     8       0   0.1 MiB
chain               8   2000    2000    2033        33      4     1       0     8       0   0.0 MiB
```

A second run reproduced it within a few percent (2030/263/1011/2033 ms → 2019/260/1012/2026 ms,
ratios 7.73× → 7.77×).

Reading it:

- **Parallel is 7.7× faster than one agent at a time** on eight independent tasks, and the
  constrained two-slot machine is 2.0× faster. The gain comes from turns overlapping: the
  simulated work is identical in every mode (`work` column), and the wall time approaches `ideal`
  (the fastest possible at that limit) within 13 ms.
- **Coordination overhead is 1–2 ms per task** when several agents overlap (13 ms over eight
  tasks). The single-agent and chain rows pay more per task (8 ms and 4 ms) because dispatch
  latency is not hidden behind other work. That is the cost floor this phase adds to a plan.
- **The dependency chain cannot be parallelized** — 2033 ms against a 2000 ms work total, 1.00× the
  single-agent wall time. It is in the table so the parallel figure is not read as a general
  speedup.
- **Queueing works**: the constrained row reached 2 active agents with 5 waiting at some point, and
  every task still completed. Nothing was dropped, no task started outside its limit (`peak` never
  exceeded `slots`, checked by the script's own exit code).
- **Retained state per agent** is small in this harness (≤2.1 MiB for 120 messages per task). The
  governor reserves 512 MiB per agent, which `benchmark:concurrency` measures against:

```
machine    cpus  auto  limit  low-mem  peak  completed  retained/agent  wall
  4.00 GiB     2     1      1        1     1         12     0.5 MiB       35 ms
  8.00 GiB     4     2      2        2     2         12       - MiB       22 ms
 16.00 GiB     8     7      7        2     7         12       - MiB       19 ms
 32.00 GiB    16     8      8        2     8         12       - MiB       18 ms
```

Note the first row: a 4 GiB machine with **two** CPUs allows **one** agent, because one CPU is held
back for the session the user is typing in. Two agents need a third spare CPU. The low-memory
ceiling of two is therefore an upper bound, not a promise, and the low-memory integration test pins
4 GiB / 4 CPUs to reach it.

The script exits non-zero if any task fails to complete, if peak concurrency exceeds the limit, if
a workspace hold is left behind, if the chain beats its own work total, or if parallel and
constrained show no gain over a single agent. All of those held in both recorded runs.

## 5. Remaining defects

1. **Plan entry point — resolved 2026-11-24.** The planner proposes and the scheduler executes;
   `PlanningPlugin.prepare` now starts the proposal through `TaskScheduler.start`, so a prompt's plan
   runs instead of being display-only. The real Electron suite records the resulting checklist and
   its completed child tasks (section 10). This item was still open when the original WP-27J report
   was written.
2. **Plan state is in-memory per run.** A process that dies mid-plan leaves its child sessions and
   jobs behind, which restart recovery resumes individually; the graph itself is not restored, so a
   restart can repeat a partially finished plan. `resume` covers this for callers that kept a
   snapshot, and nothing does yet.
3. **The multi-agent card can only show what the task projection carries.** It renders state,
   activity, elapsed time and errors, and now receives real plan tasks through the entry point. It
   still does not render dependency edges or result summaries, which would need the plan graph
   exposed to the client.
4. **No live provider was exercised.** Provider-specific tool-calling differences, rate limits and
   long-turn behaviour are unverified; only the provider-agnostic selection rules are.
5. **Cancellation of a queued-but-not-admitted child** relies on the governor dropping it from its
   queue. That path is asserted in the integration test, but it has not been exercised under a real
   provider stream that is already open.

## 6. Security findings

- Planning is analysis only: `Planner.render` states that a plan does not authorize anything, and
  the planner picks agents by their own permission ruleset plus the primary's `subagent <agent-id>`
  rule. It cannot widen what an agent may do.
- Every task runs as a child session in the parent's project and location; there is no parameter
  for placing one elsewhere, so a task result cannot cross a project boundary.
- Concurrent writers cannot interleave: mutating tasks hold the workspace exclusively, and the
  scheduler records a conflict when a task changed a file it did not declare. No path silently
  overwrites another agent's work.
- Results handed between tasks are bounded and redacted by `TaskResult.normalize`, and evidence is a
  reference to the producing session rather than a copy of its transcript, so credentials or large
  tool output are not propagated.
- A failed or cancelled task never appears as done: `TaskReport` derives status from what settled,
  and the aggregate outcome is `partial` whenever anything failed, was skipped, was cancelled or
  conflicted.
- No new security weakness was found in this phase; the permission, sandbox and isolation suites
  pass unchanged.

## 7. Performance limitations

- The measured 7.7× is scheduling behaviour with a fixed simulated turn. Real gains are bounded by
  the slowest task and by the provider: with one provider account, parallel turns share a rate
  limit, and the governor's per-provider ceiling is the only protection.
- Coordination overhead is per task, so very small tasks (a few hundred ms) spend a visible share of
  their time in dispatch; the planner's task count limit is the guard against decomposition that
  costs more than it saves.
- On low-memory machines the ceiling is 1–2 agents, so the parallel figures only apply to machines
  with spare CPUs and memory.
- Peak memory per agent was not measured under a real provider stream; the 512 MiB reservation is a
  headroom assumption validated against retained conversation state only.

## 8. WP-27 acceptance assessment

| Requirement | Status |
|---|---|
| WP-27B decomposition, plan shape, dependency validation, agent selection, planning safeguards | Met. Two decomposition defects found in this phase are fixed |
| WP-27C bounded concurrency, slots, fairness, cancellation safety, provider limits | Met, verified by `concurrency.test.ts` and the pinned-machine integration test |
| WP-27D dependency-aware scheduling, barriers, failure handling, lifecycle | Met, verified by the scheduler suites and the integration suite |
| WP-27E shared task context and result exchange | Met, verified by `task-context.test.ts`, `task-scheduler-exchange.test.ts`, `plan-summary.test.ts` |
| WP-27F safe parallel workspace modification | Met, verified by `workspace-gate.test.ts`, `task-scheduler-workspace.test.ts`, `worktree.test.ts` |
| WP-27G result aggregation and verification | Met, verified by `plan-summary.test.ts` and the failure-isolation integration test |
| WP-27H cancellation, timeout, retry, recovery, cleanup | Met, verified by `task-scheduler-lifecycle.test.ts` and the cancellation integration test |
| WP-27I progress UI | Met at the component level; it depends on defect 1 to show real plan data |
| WP-27J integration and benchmarking | Met, with the unverified items above stated explicitly |

**Assessment: the orchestration itself is complete and demonstrably safe for the paths that were
tested. It is not yet reachable from a user's prompt, and provider and macOS behaviour are
unverified.** Finish WP-27 with the plan entry point, then re-run this benchmark against a real
provider to replace the simulated turn with measured latency.

> **Update 2026-11-24:** the plan entry point and the specialist-routing defect below are now fixed
> and covered in the real Electron application. The provider and macOS limitations still stand.

## 10. Multi-agent completion pass (2026-11-24)

Base: `origin/main` `9c1add58`; branch `feature/OB-multi-agent`; Windows 11 / Bun 1.4.4. This pass
audited the existing planner, scheduler, delegation, history, verification and Agent Management
code before changing anything. Two confirmed gaps were fixed; the rest of the WP-27 surface was
reused.

### 10.1 Specialist routing defect

`Planner.assign` ranked every eligible specialist by `id.localeCompare`, then took the first. A
multi-task request therefore assigned every task to the alphabetically first eligible agent
(`business-analyst` in the common case), regardless of the task text or type. A request for an
implementation, a Java investigation, a SQL investigation, a review, tests, an Excel report and an
independent verification had no capability-based owner.

The fix reuses the selector that delegation already uses:

- `AgentSelection.score` is exported and ranks an agent by its declared capabilities, tools, skills
  and built-in keywords.
- `Planner.affinity` adds a task-type preference (for example `coding` for implementation,
  `code-review` for review, `testing` for verification) and a small generic-agent fallback.
- Ties stay deterministic by agent id; disabled, unauthorized and model-ineligible agents remain
  filtered out exactly as before.
- `verification` is now a built-in specialist (13 built-ins) and is in the orchestrator delegation
  allow-list, so independent verification has a real owner.

Regression: `packages/core/test/planner.test.ts` "routes each task to the specialist that owns its
kind of work" expects `coding`, `debugging`, `database`, `code-review`, `testing`,
`document-excel`, `verification` for the seven task types. `builtin-agent.test.ts` and
`agent.test.ts` now expect 13 built-ins including `verification`.

### 10.2 Verification evidence

Commands ran from the named package on Windows:

| Check | Command | Result |
|---|---|---|
| Built-ins, catalogue and planner | `bun test test/builtin-agent.test.ts test/builtin-agent-tools.test.ts test/planner.test.ts test/agent.test.ts` | 42 pass, 0 fail |
| Planner, scheduler, delegation, context, history, lifecycle | `bun test test/planner.test.ts test/multi-agent-plan.test.ts test/task-scheduler.test.ts test/task-scheduler-lifecycle.test.ts test/tool-subagent.test.ts test/subagent-lifetime.test.ts test/task-history.test.ts test/task-control.test.ts test/task-context.test.ts` | 100 pass, 0 fail |
| Model routing, fallback, transport, provider health, capability selection, delegation | `bun test src/model-routing.test.ts test/model-resolver.test.ts test/session-runner-fallback.test.ts test/session-runner-routing.test.ts test/session-model-transport.test.ts test/provider-health.test.ts test/capability-selection.test.ts test/tool-subagent.test.ts` | 154 pass, 0 fail |
| Production Electron plan suite | `bun run test:e2e:plan` in `packages/desktop` | 10 pass, 0 fail; 41.6 s with the rebuilt renderer |
| Production Electron agent management and history | `bun run test:e2e:settings` in `packages/desktop`, agent cases | 11 pass, 0 fail (9 agent-management cases plus 2 history cases: create, edit, conflict, duplicate, enable/disable, delete, restart, recorded execution history after restart) |
| Full Settings suite | same command | 33 pass, 1 fail: `browser-settings.spec.ts` could not open the composer; browser work is separate from this package |
| Lint and typecheck | `bun run check` from the repository root | 34/34 tasks successful, exit 0, 0 errors (anti-slop warnings remain non-fatal) |

The Electron plan suite uses the production renderer, backend, project folder and composer with only
the model scripted. It asserts one durable plan, four recorded tasks, persisted progress, restart
recovery, per-conversation isolation, light/dark rendering and a narrow window. The completed plan
folds its checklist away, so scenarios that inspect rows expand it explicitly; the assertions on
row count, task text, status and timestamps are unchanged.

### 10.3 Remaining limits

- **Live providers were not exercised.** The routing, fallback and transport suites use deterministic
  fixtures and scripted turns. No paid provider call was made, so provider-specific tool-calling and
  rate-limit behaviour remains unverified.
- **macOS was not tested.** No macOS host was available; nothing here claims macOS compatibility.
- **The browser-settings failure is outside this package.** It prevented the composer from opening
  after project creation; it is recorded rather than treated as an agent-management failure.
- **Parallel plan execution from a prompt is not asserted by the Electron suite.** The scheduler and
  integration suites cover bounded parallel execution, failure isolation, cancellation and
  workspace safety; the Electron scenarios assert the real plan and its persisted state.

### 10.4 Status after this pass

| Area | Status | Evidence |
|---|---|---|
| Built-in specialists | VERIFIED | 13 specialists, catalogue gate and planner tests |
| Intelligent agent routing | VERIFIED (deterministic fixtures) | planner regression + 100-test multi-agent suite |
| Agent delegation | VERIFIED | `tool-subagent` and `subagent-lifetime` cases in the 100-test suite |
| Sequential and dependency execution | VERIFIED | scheduler/session plan suites |
| Parallel execution and resource limits | VERIFIED at scheduler level | `multi-agent-plan`, `concurrency`, scheduler suites |
| Context/project isolation | VERIFIED at scheduler level | `task-context` and workspace-gate suites |
| Agent history and restart persistence | VERIFIED | 2 Electron agent-history cases and the 9 agent-management cases, all passing |
| Cancellation and lifecycle | VERIFIED at scheduler level | `task-control`, `task-scheduler-lifecycle` |
| Independent verification | VERIFIED as a specialist and evidence workflow | planner assignment + verification tests; no live provider |
| Multi-provider selection and fallback | VERIFIED with fixtures | 154-test routing/fallback/transport batch |
| Electron multi-agent UI | VERIFIED | plan suite 10/10 |
| Live provider compatibility | NOT TESTED | paid calls were not authorized |
| macOS | BLOCKED | no host |

## 9. Commit references

| Phase | Commit |
|---|---|
| WP-27B planner | `9cc5b605` |
| WP-27C governor | `5660d833` |
| WP-27D scheduler | `6d2756d3` |
| WP-27E result exchange | `a984d7d0` |
| WP-27F workspace safety | `46649f19` |
| WP-27G aggregation | `494633e4` |
| WP-27H cancellation, timeout, recovery | `0b0e238e` |
| WP-27I progress UI | `a3a9bb3b` |
| WP-27J decomposition fixes, integration suite, benchmark, this report | see the commit that adds this file |
