# Crash recovery report — WP-R03

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@397d35da`. Host Windows 10.0.26300 x64, Bun 1.4.4.
Captured 2026-11-22.

**Result: BLOCKED.** The required real-process crash scenarios could not be executed in this work package. No success is
claimed, and no worker timeout is treated as recovery evidence.

## 1. What exists

`packages/desktop/e2e/script-recovery/crash-recovery.spec.ts` drives the real Electron application:

| Spec | Scenario | Assertions present in the spec |
| --- | --- | --- |
| `SCRIPT-RECOVERY-A` | kill the application while a script is running, restart, verify the abandoned execution is reclaimed | pending/visible approval, execution start, kill, restart, reclaimed state, no leaked staging directory |
| `SCRIPT-RECOVERY-B` | recovery must leave a second live instance's execution untouched | two instances, kill one, survivor keeps running and its resources survive |

Both are real-process tests; neither is a mock.

A screenshot run of this feature did record output on this host: `doc/audit/screenshots/script-recovery/20261122T161442Z-645147e/`
contains two steps for `SCRIPT-RECOVERY-A`, `crash-script-running` and `crash-after-restart`, both recorded `passed`, with
captures and JSON sidecars. That is real-application evidence that the scenario's steps ran. It is **not** counted as a
passed gate, because the run did not terminate cleanly (§2) and no assertion summary exists for it — a step captured as
`passed` before a hung teardown is not proof that every assertion in the spec held.

## 2. Why they are blocked (A11)

The predecessor WP-F03 run reported that the Playwright worker does not exit within 300 s after `stop()`, in **both**
scenarios, so no assertion result was produced. WP-R03 did not change that harness. Running it again on this host is
subject to the same condition, and the sandbox-side dependency is worse here: every scripted command pays the
repo-wide `ChangeSet.reconcile` cost (~90 s), because the scoping fix lives on the unmerged
`fix/OB-sandbox-drive-lifecycle` branch (WP-R02). The crash specs run multiple scripts per scenario, so they cannot fit
the worker budget on this branch.

On 2026-11-22 the `script-recovery` feature was run for screenshots and produced two `passed` steps plus captures before
the worker failed to exit. The hang is therefore reproducible **after** the scenario's visible work, not before it — a
teardown or process-handle leak in the harness, not a script-execution failure. Diagnosing it is the first item in §5;
it was not diagnosed in WP-R03.

## 3. Required scenarios and their state

| # | Scenario | State |
| --- | --- | --- |
| CR-01 | Crash while waiting for approval, restart, verify abandoned approval handling | **BLOCKED** — no executed assertion |
| CR-02 | Crash after approval before execution; approval must not cause execution after restart | **BLOCKED** |
| CR-03 | Crash during script execution; process and directory recovery | **PARTIAL** — the scenario's steps were captured as `passed` (`crash-script-running`, `crash-after-restart`) on a prior commit, but the run did not terminate and no assertion summary was produced |
| CR-04 | Crash during cleanup; safe reconciliation | **BLOCKED** |
| CR-05 | Active execution in another instance is preserved | **BLOCKED** (spec exists) |
| CR-06 | Missing/corrupted recovery metadata fails safely | **PARTIAL** — unit-level: the drive ledger drops unparseable entries and the sandbox registry loads unreadable state as empty (WP-R02 `sandbox-lifecycle.test.ts` 8/8); not exercised for the script recovery claim |

## 4. Recovery policy that is implemented

- A script execution has a write-ahead claim (`packages/core/src/session/execution/restart.ts`); an interrupted
  `script_execute` part is detected on restart and is not reported as completed.
- Staged scripts live in the project-scoped store with an expiry; a retained script cannot be replayed without a new
  approval (`replays a retained script only as a new execution with a fresh approval`).
- The sandbox-side ownership rules (drive ledger, process registry, scratch janitor) are implemented in WP-R02 and are
  **not merged**; where they are required for safe reclamation, this branch relies on unmerged work.
- Interrupted scripts are never re-run automatically: the outcome may have external side effects, so a new explicit
  authorization is required.

## 5. What must happen before this gate can pass

1. Merge the WP-R02 sandbox lifecycle branch (scoped reconcile, ownership registry, crash matrix 20/20).
2. Diagnose why the Playwright worker does not exit after `stop()` in `script-recovery`, then run CR-01…CR-06 with the
   real application and attach per-scenario assertions, PIDs, execution state and cleanup results.
3. Run 20 real crash-recovery cycles and record each one.
