# Consolidated defect tracker — script approval, cancellation and execution state (WP-F03)

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@645147e8`.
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
| A8 | P2 | `bun run check` cannot run on this host | `bunx oxlint` panics in its allocator (`Insufficient memory to create fixed-size allocator pool`) before scanning the repository; per-file runs succeed | None possible in the repository; typecheck, namespace check and ast-grep pass | n/a | Open (host blocker, carried from D14) |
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
| Lint | A8 and A9: nothing this package introduced; both predate it and are recorded as open |
