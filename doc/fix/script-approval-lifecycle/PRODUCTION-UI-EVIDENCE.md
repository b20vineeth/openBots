# Production UI evidence — WP-R03

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@397d35da`. Host Windows 10.0.26300 x64.
Captured 2026-11-22.

## 1. Where the evidence comes from

The captures are produced by the desktop application's own screenshot harness, which launches the real Electron
application, drives it through the production IPC/HTTP surface (approval, interrupt, restart) and writes a screenshot
plus a JSON sidecar per step. Nothing here comes from a standalone demo application or a duplicated harness.

| Run | Feature | Run ID | Commit recorded in `run.json` | Scenarios | Captures | Outcomes |
| --- | --- | --- | --- | ---: | ---: | --- |
| Script execution | `script-execution` | `20261122T182529Z-645147e` | `645147e8` | 11 | 18 | 18 `passed`, 0 failed |
| Crash / restart | `script-recovery` | `20261122T161442Z-645147e` | `645147e8` | 1 | 2 | 2 `passed` |
| Application baseline | `application` | `20261122T182529Z-645147e` | `645147e8` | 3 | 4 | 4 `passed` |

Only these three runs are committed; the other run directories that the harness left in `doc/audit/screenshots/` are
older repetitions of the same scenarios and are not part of this evidence set.

Directories: `doc/audit/screenshots/script-execution/20261122T182529Z-645147e/`,
`doc/audit/screenshots/script-recovery/20261122T161442Z-645147e/`,
`doc/audit/screenshots/application/20261122T182529Z-645147e/`.

## 2. Required UI surfaces against what was captured

### Chat

| Required state | Captured step | File |
| --- | --- | --- |
| Execution requested / waiting for approval | `script-approval-pending` | `script-desktop-h-…--script-approval-pending.png` |
| Approved | `script-approval-approved` | `script-desktop-h-…--script-approval-approved.png` |
| Rejected | `script-approval-denied` | `script-desktop-h-…--script-approval-denied.png` |
| Running | `script-running` | `script-desktop-d-…--script-running.png` |
| Completed | `script-completed`, `script-success-detail` | `script-desktop-a-…--script-completed.png` |
| Failed | `script-failed` | `script-desktop-b-…--script-failed.png` |
| Cancelled | `script-cancelled` | `script-desktop-d-…--script-cancelled.png` |
| Timed out | `script-timeout` | `script-desktop-c-…--script-timeout.png` |
| Cancelled approval clears its card | `script-approval-cancelled`, `script-after-cancelled-approval` | `script-desktop-i-…` |
| Duplicate approval runs once | `script-approval-duplicated` | `script-desktop-j-…` |
| 10 approve/cancel cycles leave no approval behind | `script-approval-cycles` | `script-desktop-k-…` |

### File Activity

| Required information | Captured | File |
| --- | --- | --- |
| Files created by the execution | yes — panel and inline list | `script-desktop-a-…--script-file-activity.png`, `…--script-file-activity-panel.png` |
| No activity for a dry run | yes | `script-desktop-e-…--script-dry-run.png` |
| Modified / deleted attribution | not captured as a distinct step | — |

### Task / tool status

| Required information | Captured | File |
| --- | --- | --- |
| Execution progress and verification status | yes — success detail shows verification state | `script-desktop-a-…--script-success-detail.png` |
| Failure never reported as verified | yes | `script-desktop-b-…--script-failed.png` |
| Evidence survives an application restart | yes | `script-desktop-f-…--script-after-restart.png`, `script-desktop-g-…--script-post-restart.png` |

### Execution History, Security Audit, Task Replay, To-Do checklist

| Surface | State |
| --- | --- |
| Execution History (duration, exit status, approval outcome) | **NOT CAPTURED** as its own surface in this run |
| Security Audit (authorization decisions, denials, credential access) | **NOT CAPTURED**; covered by the audit assertions in `permission-regression.test.ts` |
| Task Replay (execution sequence, approval event, result) | **NOT CAPTURED**; covered by the replay unit tests |
| To-Do checklist panel | **NOT CAPTURED** as a separate panel |

Those four rows are gaps in the evidence, not passes. They were not in the desktop suite's step list, and WP-R03 did not
add scenarios to it.

## 3. Evidence-integrity caveats

1. **Commit recorded: `645147e8`.** That commit is an ancestor of the branch HEAD (`397d35da`), not the branch HEAD.
   Between them, `packages/app/src/session/requests/model.ts` changes by the A2 correlation fix and
   `packages/desktop/e2e/script-execution/script-execution.spec.ts` grows by the H–K scenarios. The captures are
   therefore production-UI evidence for the states above, but they were **not** re-taken from a build of the R03 branch
   HEAD, and `run.json` records the older commit.
2. **No new screenshots were taken in WP-R03.** The packaged build needed for a fresh run is blocked on this host:
   `prebuild` fails with `ENOENT` at `copyCliToResources`, and the unsigned AppContainer launcher is refused by the
   host policy (`NotSigned`). That is why the R03 work re-used this run instead of producing a second one.
3. **The crash/restart captures are partial evidence.** `SCRIPT-RECOVERY-A` recorded both steps as `passed` and wrote
   `crash-script-running` and `crash-after-restart` captures, but the Playwright worker did not exit inside its 300 s
   grace (A11), so the run is not a clean termination and is not counted as a passed crash-recovery gate. See
   `CRASH-RECOVERY-REPORT.md`.
4. The application baseline run (`APP-STARTUP`, `APP-MAIN-CHAT`, `VISUAL-MERMAID`) is the same commit; it confirms the
   application itself renders normally around the script scenarios.

## 4. What a complete UI gate still needs

- A packaged build of the branch HEAD (the prebuild failure above must be fixed first).
- New captures for: To-Do checklist, Execution History, Security Audit and Task Replay.
- Modified/deleted file attribution in File Activity.
- A crash-recovery run that terminates cleanly.
