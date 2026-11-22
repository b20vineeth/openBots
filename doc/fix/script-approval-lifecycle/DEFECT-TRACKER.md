# Consolidated defect tracker — script approval, cancellation and execution state (WP-F03, continued by WP-R03)

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@645147e8` for the A-series and `origin/main@397d35da`
for the SC-series below.
Status: **Fixed** = implementation and tests verified on this host; **Baseline** = pre-existing, reproduced on unmodified
`origin/main`; **Open** = not fixed here.

The sandbox-lifecycle package records its own D1–D16 series in `doc/fix/drive-lifecycle/DEFECT-TRACKER.md` on the
unreviewed `fix/OB-sandbox-drive-lifecycle` branch. This file continues that numbering for approval work.

## A-series — this work package

| ID | Severity | Defect | Root cause | Fix | Regression test | Status |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | P0 | Cancelling a turn while its approval is pending left the approval card on screen and the conversation blocked; the next script in that conversation could not run | `assert()` awaited the prompt and its `ensuring` only deleted the pending entry. No `permission.replied` was published, so the client (which removes a card only on that event) kept it; the audit row also stayed at `approval_required` | `abandon()` terminalizes an unanswered request exactly as shutdown does: pending entry removed, timer settled, audit resolved `cancelled`, `permission.replied` (reject) published, deferred failed. A reply claims the request first, so the operation is idempotent and never touches an answered prompt | Core `terminalizes a pending approval when its execution is cancelled` | Fixed |
| A2 | P0 | A new conversation's script approval rendered as already rejected and could not be approved — the reported sequential-execution failure | `packages/app/src/session/requests/model.ts` remembered inline decisions in one store keyed by tool-call id (`store.inline[callID]`). Tool-call ids are unique per provider response, not across conversations, so `call_1` in a new conversation inherited the previous conversation's `reject` | The remembered decision is keyed by `sessionID:callID`, matching the backend's session-scoped request | Desktop SCRIPT-DESKTOP-H (fails on `origin/main`, passes here); core session isolation tests | Fixed |
| A3 | P1 | A reply that lost a race (request already answered, cancelled or expired) raised an error toast and left a card that could never be answered | The card called `api.permission.reply` directly, bypassing `data.session.permission.reply`, which the client already uses to treat a not-found answer as "already answered" and remove the card | Both decision paths use the tolerant client helper | Desktop SCRIPT-DESKTOP-I (card count returns to zero); core `refuses an approval that arrives after its execution was cancelled` | Fixed |
| A4 | P2 | Approval audit rows for cancelled executions were never resolved | Same as A1: the audit resolution lived only in the reply, expiry and shutdown paths | `abandon()` resolves the audit row with `decision: "cancelled"`, `reason: "approval_cancelled"` | Core `terminalizes a pending approval when its execution is cancelled` asserts the audit history | Fixed |
| A5 | P2 | `SCRIPT-DESKTOP-H` (the approval gate acceptance test) fails on `origin/main` | A2 — the second execution's card was rendered as already answered | Fixed by A2 and A1 | A/B in `REPORT.md` §6 | Fixed (was Baseline/P0) |
| A6 | P2 | The desktop acceptance fixture serves one scripted model step per tool-capable request, so a prompt submitted while the previous turn is still requesting its closing message can be served the wrong step | Fixture design: `script[step++]` with a per-`setScript` index | New scenarios wait for the backend's `idle` message (recorded when a turn ends, including an interrupted one) before prompting; no sleep, fixture unchanged. The scenario's own budget scales with its cycle count | SCRIPT-DESKTOP-I/J/K | Documented limitation |
| A7 | P2 | No composer Stop control while an approval is pending | The approval panel replaces the composer by design | Not changed here; cancellation is exercised through the production interrupt endpoint, which is what another client, project removal and shutdown use | SCRIPT-DESKTOP-I/K use `POST /api/session/:id/interrupt` | Open (UX, out of scope) |
| A8 | P2 | `bun run check` cannot run on this host | `bunx oxlint` panics in its allocator (`Insufficient memory to create fixed-size allocator pool`) before scanning the repository; per-file runs succeed | **Intermittent, not permanent**: the final WP-R03 pre-push hook ran the whole chain and passed (`Found 4583 warnings and 0 errors`, 34/34 typecheck tasks). It reproduces under memory pressure, which is why WP-R01/R02 pushes failed | n/a | Open (environment hazard, carried from D14) |
| A9 | P2 | `bun run lint:changed origin/main` fails on the touched acceptance spec | `script-execution.spec.ts` already carries 16 `anti-slop` diagnostics on `main` (lines 89–450) inside its existing `toolParts()` parser, and the check requires a touched file to be clean | This package's hunk adds 205 lines from line 498 with **zero** diagnostics; its own spacing findings were fixed. Rewriting the shared parser helper is a separate change | `bunx oxlint` on `git show HEAD:…` reports the same 16 | Open (baseline file debt) |
| A10 | P1 | `test/tool-shell.test.ts` times out inside `bun run test:security` (300 s suite budget) | Defect D6: each sandboxed case runs a repo-wide `git status` in `ChangeSet.reconcile`, and this host has a repository at the home directory | Fixed on the unreviewed sandbox branch; not part of this package | Security suite reported BLOCKED, never PASSED | Baseline (blocked) |
| A11 | P2 | `e2e/script-recovery` cannot complete here | Playwright force-kills a worker that does not exit within 300 s after stop, in both scenarios | Not diagnosed further; no assertion result was produced | n/a | Open (blocked) |

## Carried forward from the sandbox-lifecycle package (not re-tested here)

| ID | Defect | Status on that branch |
| --- | --- | --- |
| D1–D5, D10, D11 | Drive-map lifecycle, deleted-target recovery, execution ownership, unattributed-mapping protection, scratch janitor | Fixed there, awaiting review |
| D6, D7 | Repo-wide `git status` in `ChangeSet.reconcile` causing 120 s shell timeouts | Fixed there, awaiting review |
| D8, D9, D12 | Abandoned `openbots-cli.exe` services and 1.1 GB of Electron profiles | Fixed there, awaiting review |
| D13 | 19 `test:security` PowerShell approval failures | Baseline (proven by A/B) |
| D14 | oxlint allocator failure on this host | Open (host); reappears here as A8 |
| D15 | Packaged-desktop and junction-escape acceptance unrun | Open (pre-existing) |

## Verification summary

| Area | Evidence |
| --- | --- |
| Cancellation and audit | Core `permission-regression.test.ts`: 4 new cases; 149 pass across the permission suites |
| Sequential executions | Desktop SCRIPT-DESKTOP-H/I/J/K in one application session; 13/13 suite pass |
| Repetition | 10 cycles in the suite run, 30 cycles in 7.7 min, and 100 cycles (200 lifecycle events) in 1.1 h — all passing, exit 0; `REPORT.md` §9.1 |
| Crash recovery | **BLOCKED** here (A11): the suite's worker does not exit. `REPORT.md` §9.3 |
| Security | `bun run test:security` **BLOCKED** by A10; 360 of 363 cases pass with 0 failures. `REPORT.md` §9.2 |
| Typecheck | core 2,133 files, app 1,780, desktop 2,864 — no errors |
| Lint | A9 predates this package and stays open. A8 did not reproduce on the WP-R03 pre-push run: `oxlint` reported 4583 warnings / 0 errors and all 34 typecheck tasks passed (`PUSH-GATE.md`) |

## WP-R03 — SC-series

States used here: **Verified** = executed and green on this host; **Partial** = the fixed behaviour was exercised but a
required scenario, surface or threshold was not; **Blocked** = the mandatory execution could not be produced here;
**Not executed** = planned and not run. No row is marked Verified on the strength of source reading.

| ID | Issue | State | Evidence | Remaining work |
| --- | --- | --- | --- | --- |
| SC-01 | Pending approval after cancellation | **Verified** | A1 `abandon()`; core `terminalizes a pending approval when its execution is cancelled`; desktop SCRIPT-DESKTOP-I clears the card and the next execution runs; permission + session suites 65/65 (`.r03-perm.log`) | none |
| SC-02 | Approval / cancellation races | **Partial** — 10 of 12 required scenarios | claim-before-resolve reply (`permission.ts`) and tolerant client helper (A3); scenarios 1–8, 10, 11 pass (see `APPROVAL-LIFECYCLE.md` §2) | scenarios 9 (backend killed with a pending approval) and 12 (delayed approval after restart) belong to the CR harness, which is Blocked |
| SC-03 | Execution-state correlation | **Verified** | A2 `sessionID:callID` in `packages/app/src/session/requests/model.ts`; server state session-scoped; session-isolation and execution suites green; SCRIPT-DESKTOP-H passes on this branch and fails on `origin/main` | none |
| SC-04 | Script mutation after approval | **Partial** — behaviour verified, gate blocked | approval binds SHA-256 of staged bytes with args/workdir/timeout/policy; runner re-hashes and compiles in-process (exit 65 on mismatch); case passes in **34.0 s** standalone and **23.0 s** inside the full-file run with the WP-R02 scoping applied, and **times out at its 120 s budget** without it; the full registered-tool file is **26/26** with the scoping | merge WP-R02 so the case fits its own budget on `main` |
| SC-05 | Duplicate execution after approval | **Verified** | reply claims the request before resolving, so a second answer returns not-found and the deferred resolves once; SCRIPT-DESKTOP-J `a duplicated approval submission runs the script once` | none |
| SC-06 | Real-process crash recovery | **Blocked** | SCRIPT-RECOVERY-A recorded 2 passed steps with `crash-script-running` / `crash-after-restart` captures, then the worker failed to exit inside 300 s (A11); CR-01, CR-02, CR-04, CR-05, CR-06 not executed | diagnose A11, then run CR-01…CR-06 with real termination |
| SC-07 | Abandoned execution directories | **Partial** | `ScriptStore.sweep` reclaims by staging time versus OS process start (Phase B §20), 12 unit cases pass; repeated-sweep safety covered | end-to-end reclaim after a real kill is the same blocked harness as SC-06 |
| SC-08 | OB-ENV credential policy | **Partial** — behaviour verified, gate blocked | case passes in **31.5 s** with the WP-R02 scoping applied, **timed out at 150 s** without it; names-only approval metadata, post-approval resolution, project scope, redaction of capture/preview/metadata | merge WP-R02; add a Task-Replay redaction assertion |
| SC-09 | Code Mode integration | **Verified** | `test/codemode.test.ts` 2/2; live `executes through Code Mode with the same approval and evidence` passed in **148.3 s**; single registration, catalog-served | none; Code Mode UI capture not produced |
| SC-10 | Security regression timeout | **Blocked** — root cause proven, fix unmerged | A/B: with the two-file reconcile scoping the two slow cases drop from timeout to 34 s / 31 s, and the **whole registered-tool file passes 26/26 in 391.5 s**; WP-R02 ran the full gate in 183 s (499 cases: 414 pass, 19 baseline fail, 66 skip) | merge `fix/OB-sandbox-drive-lifecycle`, then re-run `bun run test:security` on this branch |
| SC-11 | Missing production UI evidence | **Partial** | 11 scenarios / 18 captures `passed` from the real Electron app (`PRODUCTION-UI-EVIDENCE.md`), recorded commit `645147e8` (ancestor, not branch HEAD) | packaged build of branch HEAD; capture To-Do checklist, Execution History, Security Audit, Task Replay |
| SC-12 | Cross-platform verification | **Partial** | Windows executed across authorization, cancellation, timeout, containment, junction, credentials; macOS and Linux **Blocked** — no hosts | run the suites on both hosts, plus a `pwsh` host |
| SC-13 | Timeout and subprocess cleanup | **Partial** | timeout reported as `timed_out` (SCRIPT-DESKTOP-C); cancellation removes the shell entry and the staged file, descendant containment case passes | the 50-cycle timeout/cleanup stress threshold was not executed |
| SC-14 | Incorrect task completion status | **Verified** at tool level | `Output.status` distinguishes `completed` / `failed` / `timed_out` / `cancelled`; cancelled run reports no output path and `verification.detail` says cancelled; SCRIPT-DESKTOP-B/C/D show failed, timed out, cancelled in the UI | none |

### WP-R03 execution log

| Command (from the package directory) | Result | Log |
| --- | --- | --- |
| `packages/core`: `bun test test/permission-regression.test.ts test/session-execution.test.ts` | 65 pass, 0 fail, 262 assertions, 2.5 s | `.r03-perm.log` |
| `packages/core`: `bun test test/tool-script-execute.test.ts -t "registration"` | 2 pass, 0 fail, 6.6 s | `.r03-registration.log` |
| `packages/core`: `bun test test/codemode.test.ts` | 2 pass, 0 fail, 1.1 s | `.r03-codemode.log` |
| `packages/core`: `bun test test/tool-script-execute.test.ts` (first six live cases) | 6 pass, 13–100 s each | `.r03-script.log` |
| `packages/core`: targeted mutation / OB-ENV / Code Mode / cancellation | 2 pass, 2 timeout at 120 s and 150 s | `.r03-critical.log` |
| `packages/core`: same two cases with the WP-R02 scoping applied temporarily, then reverted | 2 pass in 34.0 s and 31.5 s | `.r03-ab-r02.log` |
| `packages/core`: `bun test test/tool-script-execute.test.ts` with the same scoping applied temporarily, then reverted | **26 pass, 0 fail**, 136 assertions, 391.5 s, exit 0 | `.r03-full-r02.log` |

No test assertion, timeout or security check was weakened to produce any row above.
