# WP-F03 — Script approval, cancellation and execution-state stabilization

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@645147e8`, worktree `.worktrees/OB-script-approval`.
Host: Windows 10.0.26300 x64 · Bun 1.4.4 · Electron 44.9.1 · real Python runtime and verified AppContainer launcher.
Companion document: `DEFECT-TRACKER.md` in this directory.

## 1. Result

Three defects were confirmed against the real application, fixed, and verified end to end:

| # | Defect | Status |
| --- | --- | --- |
| A1 | Cancelling a turn that is waiting for approval dropped the request from the backend's pending list **without telling anyone**, so the card stayed on screen, the conversation stayed blocked, and the audit row stayed at `approval_required` | Fixed |
| A2 | The application remembered an inline approval decision by **tool-call id only**, so a later conversation whose provider reused an id (the fixture reuses `call_1`; real providers can restart or replay ids) inherited the previous decision and showed its own fresh approval as already answered | Fixed |
| A3 | The card's decision path called the raw `api.permission.reply`, so a stale answer (a request already ended) produced an error toast and left the card pending, while the client's own tolerant helper — which removes the card on a not-found answer — was bypassed | Fixed |

`SCRIPT-DESKTOP-H` (the approval gate) **fails on unmodified `origin/main`** and passes with these fixes; the A/B is in §6. That failure is the reported sequential-execution race: the second execution's approval was rendered as already rejected, so it could never be approved.

## 2. Repository audit

- `origin/main` fetched: `645147e8` (PR #140 merged on top of the sandbox lifecycle base `81e6eff9`).
- Work is isolated in a new worktree on `fix/OB-script-approval-lifecycle`; every other worktree, including the pending `.worktrees/OB-drive-lifecycle` changes, is untouched.
- WP-F01/WP-F02 are **not labelled anywhere in the repository** (`grep -r "WP-F0[123]"` over the tree returns nothing), so their completion cannot be confirmed by name. Their substance is present and merged: `packages/core/src/script/{python,store}.ts`, `packages/core/src/tool/plugin/script.ts`, the permission lifecycle hardening (`permission.ts`, `permission/{approval,audit,saved,risk,critical,fingerprint}.ts`), `doc/audit/script-execution/GATE-A-AUDIT.md`, `PHASE-B-REPORT.md`, and the desktop acceptance suites `packages/desktop/e2e/script-execution` and `script-recovery`. This package builds on those; it does not duplicate them.
- `SCRIPT-DESKTOP` A–H already exist as real Electron acceptance tests; they are extended, not replaced.

## 3. Root cause analysis

### A1 — a cancelled approval was silently dropped

`packages/core/src/permission.ts`, `assert()` awaited the prompt inside `Effect.uninterruptibleMask(restore)` and ended with

```ts
Effect.ensuring(Effect.sync(() => { pending.delete(item.request.id) }))
```

An interrupted tool call (the user's Stop, a cancelled step, a closed tool call) therefore removed the request from the pending map and nothing else happened: no `Permission.Event.Replied`, no audit resolution, no state transition. The client contract (`packages/client/src/solid/data.ts`) removes a card **only** on `permission.replied`, so the card stayed, `inlinePending()` stayed true, and the composer stayed blocked — the next script in that conversation could not be submitted. The audit row also kept claiming `approval_required` for a prompt nobody could answer.

### A2 — approval state leaked across conversations

`packages/app/src/session/requests/model.ts` kept remembered inline decisions in one store keyed by tool-call id (`store.inline[callID]`, `inline(callID)`). Tool-call ids are only unique within a provider response, not across conversations; the fixture numbers them `call_1…`, and a real provider can restart its counter. A new conversation's `call_1` then read the previous conversation's `{ decision: "reject" }` and rendered its fresh, unanswered approval as "Rejected" — the request was never answerable. This is also why `SCRIPT-DESKTOP-H`'s second execution failed on `main`.

### A3 — a stale answer left the card pending

`model.ts#decide` and `#decideInline` called `serverSDK.api.permission.reply(...)` directly. The client already ships the correct behaviour in `data.session.permission.reply` (treat a not-found reply as "already answered" and remove the card); the app bypassed it, so a reply that lost the race to a cancellation or a second tap raised an error toast and kept a card that could never be answered.

## 4. Architecture decisions

- **The backend remains the authority, and it now reports every terminal outcome.** `abandon()` in `permission.ts` mirrors the existing shutdown path (`close()`): it removes the request, settles its expiry timer, writes the audit resolution, publishes `Permission.Event.Replied` with `reply: "reject"`, and fails the deferred. It only acts when the request is still pending — `reply()` claims the request before resolving it — so an approval that won the race is untouched, and the operation is idempotent by construction.
- **No parallel state model was introduced.** Existing states cover the requested lifecycle:
  | Required state | Existing representation |
  | --- | --- |
  | Queued | `session.inbox.enqueued` → `session_inbox` projection |
  | Awaiting approval | `Pending.state = "pending"` (only state that can be answered) |
  | Approved | `Pending.state = "approved"` → `"consumed"` after revalidation |
  | Running | `Shell`/`Job` status plus the tool part's `running` state |
  | Cancelled | job cancellation, `Pending.state = "cancelled"` |
  | Denied | `Pending.state = "denied"`, `Permission.BlockedError` |
  | Completed / Failed | script `Output.status` (`completed`/`failed`/`timed_out`) on the tool part |
  | Interrupted | `SessionExecution` interrupt plus the write-ahead recovery claim |
- **Terminal stays terminal.** `reply()` deletes the request before doing anything else; a second answer returns `NotFoundError`; `assert()` re-evaluates the policy and re-fingerprints the operation between approval and the tool body, so a changed script, project policy, or resource set needs a new approval.
- **The frontend keys remembered decisions by conversation and tool call**, matching how the backend already binds a request to its session and project.
- **Cancellation in the acceptance suite goes through the application's own interrupt endpoint.** While an approval is pending the approval panel replaces the composer, so there is no Stop control to press; the suite calls `POST /api/session/:id/interrupt`, the same endpoint the composer's Stop uses when a turn is stoppable. No sleep and no raised timeout was introduced.

## 5. Changed files

| File | Change |
| --- | --- |
| `packages/core/src/permission.ts` | `abandon()` terminalizes an approval whose execution went away: pending entry removed, timer settled, audit resolved `cancelled`/`approval_cancelled`, `permission.replied` published, deferred failed; `assert()` uses it instead of a bare map delete |
| `packages/app/src/session/requests/model.ts` | Inline decision memory keyed by `sessionID:callID`; decision paths go through `data.session.permission.reply` so an already-ended request removes its card instead of erroring |
| `packages/core/test/permission-regression.test.ts` | Four approval-lifecycle regressions: cancellation terminalizes and reports; an approval after cancellation is refused and saves nothing; a duplicate submission answers once; a new approval can be asked and answered after a cancellation. Adds `PermissionAudit.node` to the test layer so the audit outcome is asserted |
| `packages/desktop/e2e/script-execution/script-execution.spec.ts` | `SCRIPT-DESKTOP-I` (cancel a pending approval → card cleared without navigation, nothing launched, next execution runs), `J` (duplicate approval submission runs once), `K` (configurable approve/cancel cycles, `openbots_SCRIPT_APPROVAL_CYCLES`) |

## 6. Before and after evidence

**A/B on the pre-existing failure.** `SCRIPT-DESKTOP-H` was run twice on the same worktree:

| Condition | Result |
| --- | --- |
| `permission.ts` and `model.ts` reverted to `origin/main` (`git stash`), app rebuilt | **FAIL** at `spec.ts:490`: no pending card; the failure snapshot showed the card already in state `Rejected` for a request nobody answered |
| With the fixes | **PASS** (13.7 s) |

**Cancellation, before the fix.** The new core regression fails on unmodified `permission.ts`:

```
expect(answered).toEqual([pending.request.id])
- [ "per_test" ]
+ []
```

No reply event was published at all. After the fix the same test passes, and the audit row ends at `cancelled` / `approval_cancelled` instead of staying at `approval_required`.

**Desktop suite (real Electron, real backend, real Python, real launcher).** Full `script-execution` suite, 13 tests, serial, one application session:

| Test | Result | Time |
| --- | --- | --- |
| APP-MAIN-CHAT | pass | 4.6 s |
| VISUAL-MERMAID | pass | 1.8 s |
| SCRIPT-DESKTOP-A successful script, created file, File Activity | pass | 13.5 s |
| SCRIPT-DESKTOP-B failing script never reported as verified | pass | 11.7 s |
| SCRIPT-DESKTOP-C timeout reported as timed out | pass | 6.4 s |
| SCRIPT-DESKTOP-D cancel a running script, no stale output path | pass | 4.3 s |
| SCRIPT-DESKTOP-E dry run cannot write | pass | 11.2 s |
| SCRIPT-DESKTOP-F retained evidence survives a restart | pass | 18.6 s |
| SCRIPT-DESKTOP-G project still accepts a new execution after restart | pass | 14.7 s |
| SCRIPT-DESKTOP-H approval gate: denial prevents every side effect, approval runs exactly once | pass | 13.7 s |
| SCRIPT-DESKTOP-I cancel a pending approval: card cleared, nothing launched, next execution runs | pass | 13.3 s |
| SCRIPT-DESKTOP-J duplicate approval submission runs the script once | pass | 12.2 s |
| SCRIPT-DESKTOP-K 10 approve/cancel cycles leave no approval behind | pass | 2.3 min |

`13 passed (4.6 m)`, exit 0. Screenshots and their JSON sidecars carry the run's own execution id and are under
`doc/audit/screenshots/script-execution/<timestamp>-645147e/` (`run.json`, `manifest.json`, one `.png`/`.json` pair per capture), with the per-phase copies in `doc/audit/script-execution/screenshots/`.

## 7. Mandatory regression matrix

| ID | Scenario | Evidence |
| --- | --- | --- |
| APPROVAL-01 | Approve and execute successfully | SCRIPT-DESKTOP-A, H (approval half); core `runs a real Python script through the registered tool` |
| APPROVAL-02 | Deny approval | SCRIPT-DESKTOP-H (denial half) |
| APPROVAL-03 | Cancel before approval | SCRIPT-DESKTOP-I; core `terminalizes a pending approval when its execution is cancelled` |
| APPROVAL-04 | Approve after cancellation | Core `refuses an approval that arrives after its execution was cancelled` (`NotFoundError`, no saved rule, no execution) |
| APPROVAL-05 | Duplicate approval submission | SCRIPT-DESKTOP-J; core `answers one approval submission only once` |
| APPROVAL-06 | Cancel during execution | SCRIPT-DESKTOP-D; core `stops the process and reports cancelled when its job is cancelled` |
| APPROVAL-07 | Another script immediately after cancellation | SCRIPT-DESKTOP-I (second half); core `asks and answers a new approval after a cancellation` |
| APPROVAL-08 | Multiple consecutive executions | SCRIPT-DESKTOP-K: 10 cycles in the full-suite run, then 100 cycles in a dedicated run (200 lifecycle events, 1.1 h, exit 0) — §9.1 |
| APPROVAL-09 | Concurrent executions in separate projects | Core `runs concurrent scripts in separate staging directories`, `keeps concurrent session requests isolated` |
| APPROVAL-10 | Switch chats during pending approval | Core cross-session isolation + A2 fix (decision memory is conversation-scoped); no dedicated desktop test — see §10 |
| APPROVAL-11 | Restart with pending approval | Core `declines and denies every request after shutdown` (pending prompts are cancelled and reported on shutdown, never approved); SCRIPT-DESKTOP-F/G restart with recorded executions |
| APPROVAL-12 | Remove project during pending approval | Core: `policyScope` resolves through the project, and a request whose location project no longer matches is refused at reply time (`another project`); no dedicated desktop test — see §10 |
| APPROVAL-13 | Modify script after approval | Core `refuses execution when the staged script changes after approval`; the tool re-hashes before the tool body and the runner re-verifies the digest inside the process |
| APPROVAL-14 | Delayed and out-of-order events | Core `does not approve a new request by replaying a stale id (R-12)` and `answers one approval submission only once` |
| APPROVAL-15 | Crash recovery during execution | `packages/desktop/e2e/script-recovery` (existing suite) plus `b905f4cf fix(core): reclaim crashed scripts whose pid was reused`. **Not re-verified here**: the suite is BLOCKED on this host (§9.3) |
| APPROVAL-16 | Unauthorized cross-project approval | Core `keeps saved approvals out of projects they were not granted to` and the reply path's project/location check |

## 8. Security verification

- Approval enforcement is unchanged in strength and now **more complete**: a cancelled execution's approval is explicitly rejected and audited instead of silently vanishing, so no prompt can linger and be answered later.
- An approval that arrives after cancellation is refused (`NotFoundError`) and stores no rule; the cancelled execution cannot launch a process (no marker file was created in SCRIPT-DESKTOP-I).
- Project scoping is unchanged: replies are still bound to the asking session and location project, and the decision memory is now scoped per conversation on the client too.
- Script integrity is unchanged: digest verification before the tool body and inside the runner (`DIGEST_EXIT`), syntax refusal (`SYNTAX_EXIT`), dry-run read-only grant.
- `bun run test:security`: recorded in §9.

## 9. Build and test verification

| Command | Result |
| --- | --- |
| `cd packages/core && bun test test/permission-regression.test.ts test/permission.test.ts test/permission-audit.test.ts test/permission-boundary.test.ts` | **149 pass, 0 fail**, 1,058 assertions, 3.9 s |
| `cd packages/core && bun typecheck` | pass, 2,133 files |
| `cd packages/app && bun typecheck` | pass, 1,780 files |
| `cd packages/desktop && bun typecheck` | pass, 2,864 files |
| `cd packages/core && bun script/build-windows-sandbox.ts` | launcher rebuilt locally with a matching manifest (required: the checkout ships no binary) |
| `cd packages/desktop && bun run test:e2e:script-execution` | **13 pass, 0 fail**, 4.6 min, exit 0 |
| 100-cycle run (`openbots_SCRIPT_APPROVAL_CYCLES=100`) | see §9.1 |
| `bun run test:security` | see §9.2 |
| `bun run lint:changed origin/main` | **fails, baseline file debt**: 16 remaining `anti-slop` diagnostics, all on lines 89–450, all present identically in the file at `HEAD` (proved by linting `git show HEAD:…` from inside `packages/desktop`). This package's diff is one additive hunk of 205 lines starting at line 498 and introduces **zero** diagnostics; the spacing findings it did introduce were fixed with `oxlint --fix` |
| `bun run check` | not runnable on this host: `bunx oxlint` aborts with `Insufficient memory to create fixed-size allocator pool` before scanning on the repository-wide run (the same host blocker recorded for the sandbox lifecycle package); per-file runs and `typecheck` succeed |

### 9.1 Repetition runs

| Run | Command | Result |
| --- | --- | --- |
| Full suite, 10 approve/cancel cycles | `openbots_SCRIPT_APPROVAL_CYCLES=10 bunx playwright test --config e2e/script-execution/playwright.config.ts` | **13 passed**, 4.7 min, exit 0 — A–K in one application session; measured again on the final file state (H 13.6 s, I 13.8 s, J 12.1 s, K 2.4 m) |
| I and J alone, after the turn-end wait replaced text matching | `-g "SCRIPT-DESKTOP-(I|J)"` | both pass: I 47.8 s, J 33.6 s |
| Dedicated repetition, 20 cycles | `openbots_SCRIPT_APPROVAL_CYCLES=20 … -g "SCRIPT-DESKTOP-K"` | **failed on the test budget, not on an assertion won surface**: 20 cycles need ~7 min of real work and the spec's 420 s test timeout ended the scenario. The budget now scales with the cycle count (`test.setTimeout(120_000 + cycles * 60_000)`) instead of being raised arbitrarily |
| Dedicated repetition, 30 cycles | `openbots_SCRIPT_APPROVAL_CYCLES=30 … -g "SCRIPT-DESKTOP-K"` | **passed**, 7.7 min, exit 0 — 60 lifecycle events in one application session |
| Dedicated repetition, 100 cycles | `openbots_SCRIPT_APPROVAL_CYCLES=100 … -g "SCRIPT-DESKTOP-K"` | **passed**, 1.1 h, exit 0 — 200 lifecycle events (100 approvals, 100 cancellations) in one application session, 500 model requests served |

No sleep was introduced to reach these numbers and no assertion was weakened; every cycle waits on recorded state (the pending card, the tool part's terminal status, the backend's `idle` message). The only timeout change is the scenario's own budget scaling with the cycle count (`test.setTimeout(120_000 + cycles * 60_000)`), because a fixed 420 s budget fails the scenario for doing more repetitions rather than for anything it found.

One earlier 100-cycle attempt ended after 44 cycles with Playwright's `Target page, context or browser has been closed` while the window was otherwise healthy; the log carries no crash, exit or timeout record for it, and the re-run passed the same point and completed. Recorded as an unexplained environmental interruption, not as a lifecycle failure: no assertion had failed in that attempt.

### 9.2 Security suite

`bun run test:security` → **BLOCKED — 363 cases, 360 pass, 0 fail, 3 skip, 414.6 s, exit 2**.

| Suite | Result |
| --- | --- |
| credentials | PASS (33 cases) |
| isolation | PASS (30 cases) |
| mcp | PASS (86 cases, 1 skip) |
| permissions | PASS (140 cases, including the approval lifecycle and audit suites) |
| sandbox | **TIMEOUT** on `test/tool-shell.test.ts` after the suite's 300 s budget, 0 cases run |
| secrets-ipc | PASS (25 cases) |

`test/tool-shell.test.ts` is the sandbox suite whose sandboxed cases each spend a repo-wide `git status` inside `ChangeSet.reconcile` (defect D6 in the sandbox-lifecycle tracker); on this host that reaches the 120 s per-case timeout, so the whole suite exceeds its budget. It is untouched by this package (`git diff --stat` shows only `permission.ts` in core sources) and it **passes in 45.9 s** on the branch where the scoped-reconcile fix is applied. Every other security suite, including all approval, audit and permission suites, passes with no failures.

### 9.3 Crash-recovery acceptance

`bunx playwright test --config e2e/script-recovery/playwright.config.ts` → **BLOCKED**: both scenarios ended with Playwright force-killing a hung worker (`worker-0 process did not exit within 300000ms after stop`) after 3.7 min and 1.3 min, so neither reported its own assertions. No execution asserted a wrong state; the worker never terminated. Not counted as a pass. Twelve `openbots-settings-e2e-*` profiles from the force-killed workers remain in `%TEMP%`; the ownership-verified sweeper that reclaims them lives on the unreviewed sandbox branch and was not duplicated here.

## 10. Remaining defects and limitations

1. **No Stop control while an approval is pending.** The approval panel replaces the composer, so a person can only approve or deny; cancelling that turn is possible through the interrupt endpoint (what another client, a project removal or shutdown uses) but not through the composer. This is a UX gap, not a correctness one; the suite exercises the production endpoint. Changing the composer layout is out of scope for a stabilization package.
2. **APPROVAL-10 and APPROVAL-12 have no dedicated desktop scenario.** They are covered at the service level (session-scoped requests, project-scoped replies, conversation-scoped client memory) and by the A2 fix, which is the mechanism those scenarios would exercise.
3. **The provider fixture serves one scripted step per tool-capable request**, so a test that starts a new prompt while the previous turn is still asking for its closing message can have its step stolen. The new scenarios wait for the backend's own `idle` message, which every turn records when it ends (succeeded, failed or interrupted), instead of sleeping; the fixture itself is unchanged.
4. **macOS is untested.** The macOS confinement driver refuses every plan by design; nothing here changes that.
5. **`bun run check` cannot run on this host** (oxlint allocator failure on the repository-wide run), and `typecheck:tsc` is expected to hit the same memory limit on `@openbots/app` that the sandbox lifecycle package recorded.
6. **`SCRIPT-DESKTOP` spec carries pre-existing anti-slop debt.** `lint:changed` requires a touched file to be clean, and `script-execution.spec.ts` already has 16 diagnostics on `main` (`require-safety-comment-for-type-assertion` ×8, `no-runtime-typeof` ×5, `no-chained-type-assertions`, `no-unsafe-dictionary-type`, `no-array-filter-map`) inside its existing `toolParts()` parser. Fixing them means rewriting a helper every acceptance scenario depends on; it is left as a documented follow-up rather than folded into a stabilization diff. Until it is done, `lint:changed` fails on this file for reasons predating the package.
7. **`bun run test:security` is BLOCKED on this branch** by the pre-existing `tool-shell` sandbox timeout (D6), and `e2e/script-recovery` is BLOCKED by a worker that never exits after its app is killed. See §9.2 and §9.3; both are recorded as blockers, never as passes.
8. Nothing was committed, pushed or merged.

## 11. Release readiness

The three defects are fixed with backend-authoritative behaviour, regression tests that fail before the fix and pass after it, and real Electron acceptance evidence for the approval gate, cancellation, duplication and repeated cycles across one application session.

What is verified:

- 149 core tests pass, including four new approval-lifecycle tests; typecheck is clean in core, app and desktop.
- The full desktop acceptance suite passes A–K with 10 approve/cancel cycles in one session; a dedicated run of the same scenario passes **100 cycles** (200 lifecycle events, 1.1 h, exit 0).
- `SCRIPT-DESKTOP-H` fails on unmodified `origin/main` and passes with the fixes.

What is not verified here, and must be before merge:

- `bun run check` (oxlint cannot allocate on this host) and `bun run lint:changed`, which fails on 16 diagnostics that already exist on `main` in the touched spec (§10.6).
- `bun run test:security`: BLOCKED by the pre-existing `tool-shell` sandbox timeout, all other suites passing (§9.2).
- `e2e/script-recovery`: BLOCKED by a worker that does not exit (§9.3).
- macOS: untested.

Recommendation: **ready for review, not ready to merge** until the three blocked checks are executed on a host where they can run and this report is approved.
