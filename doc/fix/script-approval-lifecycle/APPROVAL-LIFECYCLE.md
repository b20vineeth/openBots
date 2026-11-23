# Approval lifecycle verification — WP-R03

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@397d35da`. Host Windows 10.0.26300 x64, Bun 1.4.4.

## 1. Existing lifecycle (reused)

| Requirement | Representation in the codebase | Verified |
| --- | --- | --- |
| Request execution | `script_execute` tool call → `Permission.assert` | Suite registration case |
| Permission evaluated | `permission/risk.ts`, `permission/critical.ts`, saved modes | `permission-regression.test.ts` 65/65 with session suite |
| Approval requested | `Pending.state = "pending"`, `Permission.Event.Requested`, audit `approval_required` | Suite cases |
| Approve / deny | `reply()` claims the request, then resolves; audit `approved`/`denied` | Suite cases |
| Cancel while pending | `abandon()` removes the request, settles the timer, publishes `permission.replied` (reject), audits `cancelled` | `terminalizes a pending approval when its execution is cancelled` |
| Session terminates | Session shutdown calls the same terminal path | Permission suite |
| Application terminates | `close()` mirrors `abandon()` | Permission suite |
| Execution starts / completes | Shell job plus tool part status; `Output.status` `completed`/`failed`/`timed_out` | Live suite cases |

Correlation is `sessionID:callID` in the client (`packages/app/src/session/requests/model.ts`) and session-scoped on the
server. The mechanism was preserved, not replaced.

## 2. Required race scenarios

| # | Scenario | State | Evidence |
| --- | --- | --- | --- |
| 1 | Cancel immediately before approval | **PASS** (core) — cancelled prompt is terminalized and a late reply is refused | permission suite |
| 2 | Cancel immediately after approval | **PASS** (core) — reply claims first; cancellation cannot retract an accepted request | permission suite |
| 3 | Approve after cancellation | **PASS** — `refuses an approval that arrives after its execution was cancelled` | permission suite |
| 4 | Reject after cancellation | **PASS** — same terminal rule, reply returns not-found | permission suite |
| 5 | Duplicate approval responses | **PASS** — second reply returns `NotFoundError`; deferred resolved once | permission suite |
| 6 | Cancel during process startup | **PASS** — cancellation test cancels after the job is visible and before completion | suite `stops the process…` |
| 7 | Cancel during script execution | **PASS** — job cancellation stops the process and reports `cancelled` | suite case |
| 8 | Close application with pending approval | **PASS** (historical WP-F03 verification, merged) | `doc/fix/script-approval-lifecycle/REPORT.md` |
| 9 | Terminate backend with pending approval | **NOT RUN** in WP-R03 (needs real-process CR harness) | — |
| 10 | Multiple approvals in one session | **PASS** — desktop SCRIPT-DESKTOP-J (sequential executions) | merged evidence |
| 11 | Approvals in different sessions | **PASS** — session-isolated store keyed by `sessionID:callID` | A2 fix + tests |
| 12 | Delayed approval events after restart | **NOT RUN** | — |

Duplicate execution after approval is prevented by the claim-before-resolve order and by the revalidation between
approval and body (`assert()` re-evaluates policy and re-fingerprints). No assertion was relaxed.

## 3. What was re-executed in WP-R03

| Command (from `packages/core`) | Result | Log |
| --- | --- | --- |
| `bun test test/permission-regression.test.ts test/session-execution.test.ts` | **65 pass, 0 fail**, 262 assertions, 2.5 s | `.r03-perm.log` |
| `bun test test/tool-script-execute.test.ts -t "changes after approval|OB-ENV|Code Mode|job is cancelled"` | cancellation **PASS 131 972 ms**; Code Mode **PASS 148 344 ms**; mutation **timed out 120 003 ms**; OB-ENV **timed out 150 003 ms** | `.r03-critical.log` |
| The two timed-out cases, with the WP-R02 reconcile scoping applied temporarily and then removed | **PASS 34 016 ms** and **PASS 31 488 ms** | `.r03-ab-r02.log` |
| `bun test test/tool-script-execute.test.ts` (whole file, 26 cases) with the same scoping applied temporarily | **26 pass, 0 fail**, 136 assertions, 391.5 s — cancellation case **19 185 ms** | `.r03-full-r02.log` |

The two timeouts are the shared `ChangeSet.reconcile` cost (SC-10), proven by the same A/B recorded in
`SECURITY-TEST-MATRIX.md` §2.1: with the scan bounded to the project, both cases reach and pass every assertion. No
approval assertion was relaxed, and the cancellation case — the one this work package is about — passes on the branch as
it stands.

## 4. Remaining gaps

- Backend termination with a pending approval (scenario 9) and delayed approval delivery after restart (scenario 12)
  are part of the crash-recovery harness, which is BLOCKED on this host (see `CRASH-RECOVERY-REPORT.md`).
- The 100-cycle cancellation stress target was not executed in WP-R03; the merged WP-F03 run covers 100 successful
  approvals, not 100 cancellations.
