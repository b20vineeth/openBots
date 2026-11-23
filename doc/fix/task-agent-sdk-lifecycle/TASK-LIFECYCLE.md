# Task lifecycle verification — WP-R04

Branch `fix/OB-task-sdk-lifecycle`, base `origin/main@35f28a08`. Host Windows 10.0.26300 x64, Bun 1.4.4.
Captured 2026-11-22.

## 1. What the existing implementation provides

| Concern | Implementation |
| --- | --- |
| Durable task state | `session_task_plan`, `session_task`, `session_task_edge`, `session_task_evidence` projections written by `TaskStore` |
| Transitions | `TaskScheduler` validates every change; states are `pending`, `ready`, `running`, `completed`, `failed`, `cancelled`, `interrupted`, `skipped` |
| Dependencies | the plan DAG (`session_task_edge`) gates `ready`; there is no second workflow engine |
| Verification | pure function `session/verification.ts` over plan + task states + durable evidence rows, so a restart recomputes exactly what ran |
| Plan identity | `Planner.planIDFor(request)` — a stored plan is the memo, so a repeated Step never plans twice |
| Evidence | execution rows plus `session_task_evidence`; the report is derived, never asserted by an agent |

## 2. Verification status semantics

`VerificationReport` separates the facts the brief requires:

| Fact | Representation |
| --- | --- |
| Execution completed | task state `completed` |
| Files created or modified | evidence rows of the file kinds |
| Build completed | `check-build` evidence from a real build/compile/typecheck command |
| Tests completed | `check-tests` evidence from a test command |
| Verification completed | report decision `verified` |
| Verification failed | decision `failed` with the failing check named |
| Verification not run | decision `not_run` when nothing mandatory ran |
| Verification blocked | decision `blocked` when a mandatory check has no evidence or a dependency failed |

A task that wrote source files without compiling is therefore `completed` with verification `not_run`, never
`verified`. `packages/core/test/verification.test.ts` asserts that a test run is not build evidence (10/10 pass).

## 3. Executed

| Command (from `packages/core`) | Result |
| --- | --- |
| `bun test test/task-store.test.ts test/task-lifecycle.test.ts` | **29 pass, 0 fail**, 2.12 s |
| `bun test test/task-lifecycle.test.ts test/task-store.test.ts` inside the 10-file regression run | included in **143 pass, 0 fail** |

The one baseline failure from WP-F06 (`task-store.test.ts:564`, verification reported `not_run` while only a test run was
recorded) stays fixed by the fixture recording the build command it ran: `check-build` now consumes real build evidence.
No production code and no assertion changed for it.

## 4. Gaps

- Verification status was not re-checked end-to-end in the desktop UI (no packaged build on this host).
- Task recovery across a real crash (AG-11) was not executed; the projections are restart-safe by construction, which is
  not evidence.
