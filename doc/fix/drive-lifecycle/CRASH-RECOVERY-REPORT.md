# Crash recovery report — real process termination

Branch `fix/OB-sandbox-drive-lifecycle`, base `origin/main@81e6eff9`. Host Windows 10.0.26300 x64, Bun 1.4.4.
Captured 2026-11-22. Every case below kills a **real** process or removes a real directory; none is simulated and no
process-termination mock is used.

## 1. What recovery must guarantee

1. A resource (drive letter, scratch directory, profile, service) is reclaimed only when it is provably OpenBots-owned
   and its owner is gone.
2. A resource still used by a live execution or another application instance is never touched.
3. Ownership metadata that is missing, truncated or unreadable never authorises a destructive action.
4. An interrupted execution is not reported as completed, and its pending approvals are not silently resolved.

## 2. Executed scenarios

`cd packages/core && bun test test/sandbox-drive-lifecycle.test.ts` → **11 pass, 0 fail**, 31.4 s
(`.audit-r02-lifecycle.log`). The table maps each required scenario to the case that exercises it.

| # | Required scenario | Case | Result |
| --- | --- | --- | --- |
| 1 | Kill during sandbox initialization | not directly exercised: the kill cases act after the mapping is recorded, which is the earliest point any state exists | **NOT RUN** (gap, see §4) |
| 2 | Kill during script execution | *cancelled execution is reclaimed after the process is terminated* (`SIGTERM` on a holding worker) | **PASS** |
| 3 | Kill a sandbox worker during execution | *sandbox worker crash leaves a recoverable mapping, not a leaked letter* (`SIGKILL`; ledger still names the drive; next process reclaims it) | **PASS** |
| 4 | Kill a backend during an active operation | no case starts and kills a real backend service | **NOT RUN** (gap, see §4) |
| 5 | Terminate during resource cleanup | no case interrupts a sweep mid-pass | **NOT RUN** (gap, see §4) |
| 6 | Restart after an unexpected shutdown | *application restart recovers every mapping no live process owns* (two killed owners, fresh process reconciles both) | **PASS** |
| 7 | Restart with valid active resources from another instance | *concurrent executions take distinct letters and release independently*; profile suite *keeps the service of an instance that is still running* | **PASS** |
| 8 | Restart with missing or corrupted ownership metadata | deleted-target case proves textual evidence still releases; *treats an unreadable registry as empty rather than authorizing anything* (`sandbox-lifecycle.test.ts`, 8 pass) proves corrupt ownership metadata cannot authorise a kill; the drive ledger's `load` drops unparseable entries and keeps them as `unreadable` | **PARTIAL** — corrupt-file recovery is covered at unit level, not through a killed process |

Additional executed cases from the same file:

| Case | Duration |
| --- | --- |
| normal execution releases its mapping | 0.8 s |
| failed execution releases its mapping (`exit 7`) | 0.7 s |
| execution timeout is reclaimed after the worker is killed | 0.7 s |
| forced termination with a deleted target is reclaimed from the ledger | 0.8 s |
| 100 consecutive execution cycles leave no mapping behind | 21.6 s |
| a pre-existing user mapping is never taken or removed | 0.7 s |
| drive-letter exhaustion is reported without touching the occupied letters | 2.1 s |

## 3. Repetition target — 20 real crash cycles

The work package asks for 20 real-process crash-recovery cycles. The suite's crash case is repeated 20 times as
separate processes (each iteration kills a worker with `SIGKILL` and reclaims the letter in a new process), with the
result recorded in §5 of `REPORT.md`. Command and count: `for i in $(seq 1 20); do bun test test/sandbox-drive-lifecycle.test.ts -t "sandbox worker crash"; done`.

## 4. Gaps and their classification

| Gap | Why it is not claimed as passing | Severity |
| --- | --- | --- |
| kill during initialization | no state exists to leak until the ledger entry is written; the window is covered by the ledger's `allocating` state, but no test kills in that window | P2 |
| kill a real backend during an operation | the desktop backend needs a packaged build, which is blocked (§`PACKAGED-SECURITY-REPORT.md`) | P1, environment |
| interrupt a sweep mid-pass | sweeps are bounded and idempotent by design, but no test kills one mid-pass | P2 |
| corrupt ledger through a killed process | unit coverage only (`sandbox-lifecycle.test.ts` 8 pass; ledger parse drops unreadable entries) | P2 |
| interrupted task marked completed | owned by the task/session layer, not changed here; existing `task-lifecycle` and `task-scheduler-lifecycle` suites were not re-run in this work package | P1, needs a run |

A gap is a gap: none of the rows above is reported as verified.

## 5. Safety properties observed during recovery

- Reclaiming a letter requires a ledger record naming that drive **and** a drive table that still names the recorded
  directory (or a successful filesystem verification). A retargeted letter fails both checks and is kept.
- A mapping with no ledger record is reported as `unattributed` and is never removed, even when its target is gone.
- The scratch janitor requires an OpenBots prefix, the per-user temp root, a missing target, no ledger reference and
  an age over the bound. One missing condition keeps the directory.
- A profile is removed only with fixture ownership evidence and, when a service is registered, only after its image is
  verified inside the profile and its parent is gone.
- A corrupt process registry loads as empty, so it can never authorise a signal.
