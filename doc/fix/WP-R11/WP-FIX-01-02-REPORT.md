# WP-FIX-01 / WP-FIX-02 — corrective work package report

Implementation and verification record for the two corrective work packages on the existing integration
branch. Scope was limited to confirmed defects: the conversation quote-isolation P0 and the eight
`packages/core` `session-runner` failures.

## 1. Baseline and branch

| Item | Value |
|---|---|
| Repository | `b20vineeth/openBots` |
| `origin/main` | `c75c702bc42026709b82a49b3f88891f467fec8a` |
| PR #181 state at start | **OPEN, not merged**; head `48c7bde33cf2e78db120c854484b638e166f18b0` |
| Integration branch | `feature/OB-r11-integration` |
| Worktree reused | `.worktrees/OB-r11-fix` (renamed from the previous pass's worktree; dependencies reused, no reinstall) |
| Sync commit | `9d651a79` — merge of `origin/main` into the integration branch (no conflicts) |
| Correction commit | `03515e1f` — core runtime correction (this package) |

PR #181 had **not** been merged, so the corrective work continues on the same branch and PR as the brief
requires. The branch was brought up to date with `origin/main` first: `git merge origin/main` applied
cleanly, including the `doc/fix/intelligence/R10-REPORT.md` resolution that keeps both the log-analysis
and impact-analysis sections.

## 2. Confirmed defect inventory

| ID | Defect | Reproduced | Status after this package |
|---|---|---|---|
| D-R11-05 | A conversation shows a quote card belonging to another conversation after switching back | Yes — `OB33-E2E-05` failed on the unmodified branch | **OPEN, intermittent** — passes and fails across runs of the same build (see §4) |
| OB33-E2E-05 | Same scenario as an acceptance test | Yes | **FLAKY** — 1 pass / 1 fail over two full runs |
| D-R11-07 | Eight `packages/core` `session-runner` failures: `"cancelled"` vs `"aborted"` and injected capability context | Yes — 8 fail / 228 pass on the unmodified branch | **RESOLVED** — 236 pass / 0 fail (§3) |

Reproduction commands (package-scoped, per repository rule):

```
packages/core:  bun test test/session-runner.test.ts
packages/desktop: node node_modules/electron-vite/bin/electron-vite.js build
                  npx playwright test --config e2e/quote/playwright.config.ts
```

Before the correction the core file reported `228 pass / 8 fail`, and the quote suite reported
`9 passed / 1 failed (OB33-E2E-05) / 5 not executed` — matching the previous R11 report.

## 3. Core runtime correction

### 3.1 Tool settlement used an unrecognized error type (5 of the 8 failures)

- **Tests:** `interrupts runner continuation when a question is cancelled`,
  `interrupts runner continuation on a decline after settling an ordinary tool error`,
  `durably fails blocked local tools when a step is interrupted`,
  `durably fails blocked local tools when interrupted while awaiting settlement`,
  `does not recover malformed input after sibling execution is interrupted`.
- **Source:** `packages/core/src/session/runner/step.ts`.
- **Expected:** a declined or interrupted tool call settles with `{ type: "aborted" }`; the step itself
  fails with `{ type: "aborted", message: "Step interrupted" }`.
- **Actual:** tool settlement used `{ type: "cancelled", message: "Tool execution cancelled" }`.
- **Root cause:** commit `db233e7b` ("settle script execution and restore sandbox launch") replaced the tool
  settlement type with `cancelled` for declines and interrupted tools. `aborted` is the established
  contract: `session/runner/publish-llm-event.ts` stamps the child-session reference only for
  `error.type === "aborted"`, `session/execution/restart.ts` reports crash interruption with `aborted`, and
  the crash-recovery tool settlement in `runner/llm.ts` also uses `aborted`. No test and no consumer uses
  `cancelled` for a tool error. Cancellation is still reported as `cancelled` by the task and execution
  lifecycle (`session/task-scheduler.ts`, `task.ts`, `session.execution.interrupted`), so the distinction the
  commit wanted is preserved at the level that owns it.
- **Correction:** restore `aborted` for declined and interrupted tool settlement and keep `STEP_INTERRUPTED`
  as-is. No assertion was relaxed; the tests were already asserting the documented contract.
- **Regression evidence:** `test/session-runner.test.ts` → **236 pass, 0 fail**.

### 3.2 Capability guidance described the wrong request (3 of the 8 failures)

- **Tests:** `continues after an unrecognized mid-stream provider failure`,
  `continues an incomplete stream after observable text`,
  `continues an incomplete stream after settling a local tool`.
- **Source:** `packages/core/src/session/context.ts`, `packages/core/src/session/inbox.ts`.
- **Expected:** after an interrupted stream the continuation prompt
  (`The previous response was interrupted…`) is the final turn of the next request.
- **Actual:** the request ended with a `<capability_selection>` **system** message whose text was
  `No capability matched …`, and the assistant's partial output was displaced from `messages.at(-2)`.
- **Root cause:** `SessionContext.select` derived the capability selection from
  `SessionHistory.latestUserMessage`, but the drain prepares context **before** `SessionInbox.promote`
  delivers the admitted prompt (deliberately — a blocked instruction baseline must leave input pending).
  The first request therefore selected nothing (`capability-selection.ts` returns an empty selection for an
  empty task), and the second request selected against the prompt that had just been answered, emitting a
  chronological instruction notice *after* the continuation prompt.
- **Correction:** `SessionInbox.pendingUserPrompt` reads the earliest pending user prompt, and
  `SessionContext.select` falls back to it when no user message is delivered yet. Each request now describes
  the prompt it is about to answer; the spurious notice disappears and the continuation prompt stays last.
- **Consequential expectation update:** `reloads a model switch before a tool-driven continuation step`
  pinned the first request's baseline as exactly `["Initial context"]`, i.e. it encoded the lagging
  selection. Its expected system parts now include the capability guidance for the prompt being answered.
  The assertion is still exact (full array equality); nothing was skipped or relaxed.
- **Regression evidence:** `test/session-runner.test.ts` → **236 pass, 0 fail**; capability, instruction and
  queue suites → **87 pass, 0 fail**; `session-queue` + `session-runner` → **252 pass, 0 fail**.

### 3.3 Defect table (required form)

| Test | Source file | Expected | Actual | Root cause | Correction | Evidence |
|---|---|---|---|---|---|---|
| interrupts runner continuation when a question is cancelled | `core/test/session-runner.test.ts` | declined tool error `aborted` | `cancelled` | `db233e7b` changed the type; no consumer knows `cancelled` | restore `aborted` | 236/236 |
| interrupts runner continuation on a decline after settling an ordinary tool error | same | declined tool error `aborted` | `cancelled` | same | same | 236/236 |
| durably fails blocked local tools when a step is interrupted | same | `aborted` / "Tool execution interrupted" | `cancelled` / "Tool execution cancelled" | same | same | 236/236 |
| durably fails blocked local tools when interrupted while awaiting settlement | same | `aborted` | `cancelled` | same | same | 236/236 |
| does not recover malformed input after sibling execution is interrupted | same | `aborted` | `cancelled` | same | same | 236/236 |
| continues after an unrecognized mid-stream provider failure | same | continuation prompt is the final message | capability notice appended last | selection computed before promotion | select pending prompt | 236/236 |
| continues an incomplete stream after observable text | same | assistant partial at `at(-2)`, continuation at `at(-1)` | notice inserted between them | same | same | 236/236 |
| continues an incomplete stream after settling a local tool | same | same | same | same | same | 236/236 |

## 4. Conversation quote isolation (D-R11-05 / OB33-E2E-05)

**Status: STILL OPEN — intermittent.** Two full runs of the same production-Electron suite on the same
build disagreed, so this package does not claim the defect is fixed.

- Run 1 (branch `03515e1f`): **15 passed, 0 failed** — including `OB33-E2E-05` and the five scenarios that had
  never run.
- Run 2 (same build, same command): `OB33-E2E-05` **failed** after 30 s. The source conversation rendered an
  empty editor with **one quote card** whose text was `How does the payment API charge a card?` — the source
  conversation's own user message. The card resurfaces from the source conversation's persisted draft, not
  from the injection conversation's draft.

The defect is therefore a persistence/state race on the per-conversation draft, not a quote-rendering bug:
a draft that was cleared in an earlier scenario is written back afterwards and restored when the conversation
is reopened. No renderer source was changed by this package, and the failing assertion is unchanged.

Run 1 result (all scenarios, both code-block and quote specs):

```
packages/desktop:
  OB33-E2E-01 Quote adds a composer reference without sending
  OB33-E2E-02 multiple quotes keep order, reject duplicates and clear
  OB33-E2E-09 a sentence quote sends only the selected excerpt with its source reference
  OB33-E2E-03 sent quotes render and reach the model as untrusted escaped context
  OB33-E2E-04 a sent reference jumps to and highlights its source
  OB33-E2E-05 a quoted draft survives chat switching and restart
  OB33-E2E-06 Quote is keyboard operable and returns focus to the composer
  OB33-E2E-07 quotes are authorized per project and allowed across sessions of one project
  OB33-E2E-08 long quotes expand and the composer renders in both themes
  OB33-E2E-09 composer submission control remains the only send path
  OB33-E2E-10 message actions stay hidden until hover and the selection quote floats alone
  code-block: 2 scenarios
  → 15 passed, 0 failed, 0 skipped
```

### 4.1 Evidence that the earlier subset run does not isolate the cause

A first attempt at a causal check ran only `OB33-E2E-0[1345]` with the capability correction reverted. That
run failed for an unrelated reason: test `OB33-E2E-02` is the scenario that clears the source conversation's
draft, and skipping it left `Use Stripe and Spring Boot.` in the editor. The subset result is therefore
**not** evidence about D-R11-05, and no causal claim is made from it.

### 4.2 Diagnosis for the follow-up package

The quote UI and insertion handler already address the source conversation explicitly
(`prompt.capture({ dir, id })`, `ComposerQuotes` reads the editor's own draft). The remaining symptom is a
**draft being restored after it was cleared**, which points at more than one composer state instance owning
the same persisted key: the route/tab composer and a `capture({ dir, id })` composer are separate objects
(`packages/app/src/composer/persistence.tsx`, `load`) that flush to the same `Persist.serverScoped` prompt
key. A late flush from the stale instance wins. The follow-up should make the per-conversation composer a
single instance (or reject a flush whose state is no longer the live one) before D-R11-05 is closed.

## 5. Verification recorded by this package

| Command (package directory unless stated) | Result |
|---|---|
| repo root `bun run check` | **34/34 tasks successful**, no type errors |
| `packages/core` `bun test test/session-runner.test.ts` | **236 pass, 0 fail** |
| `packages/core` `bun test test/session-queue.test.ts test/session-runner.test.ts` | **252 pass, 0 fail** |
| `packages/core` `bun test test/capability-selection.test.ts test/capability.test.ts test/instruction-state.test.ts test/instructions.test.ts test/session-queue.test.ts test/session-execution.test.ts` | **87 pass, 0 fail** |
| `packages/core` `bun run typecheck` | clean (2,167 files, 2 projects) |
| `packages/desktop` production build (`electron-vite build`) | succeeds |
| `packages/desktop` `npx playwright test --config e2e/quote/playwright.config.ts` | **15 passed** |

## 6. Not executed in this package

- The previously passing Electron suites (lifecycle, settings, plan, File Activity, browser-app) were not
  re-run in this pass; the change set touches only `packages/core` session context/runner and one core test.
  They remain recorded as passing on `48c7bde3` and must be re-run before the merge decision.
- Windows/macOS matrix, production scenarios D–L, scheduler execution with the app closed, EXT-08/EXT-15 and
  the AppContainer launcher remain **BLOCKED / NOT TESTED** exactly as recorded in `DEFECT-TRACKER.md`.
- GitHub Actions remains **BLOCKED** at job start by the account payment/spending-limit condition. No CI result
  is claimed for this package.

## 7. Status

| Item | Status | Evidence |
|---|---|---|
| D-R11-05 | **PARTIAL / OPEN** | intermittent; two full runs disagreed (§4) |
| OB33-E2E-05 | **FLAKY** | 1 pass, 1 fail over two runs of `03515e1f` |
| Complete quote regression | **PARTIAL** | 15/15 on run 1; 14/15 on run 2 |
| Core test failures (8) | **VERIFIED** | 236/236 `session-runner`, 252/252 with queue, 87/87 related |
| Session cancellation contract | **VERIFIED** | tool settlement restored to `aborted`; 236/236 |
| Capability-context enforcement | **VERIFIED** | selection describes the request being answered; 236/236 |
| Root verification | **VERIFIED** | `bun run check` 34/34 |
| Production build | **VERIFIED** | `electron-vite build` succeeds |
| Production Electron E2E (quote suite) | **PARTIAL** | one full green run, one regression run red |
| Windows verification | **VERIFIED** (this host) | all commands above ran on Windows 11 x64 |
| macOS verification | **NOT TESTED** | no host |
| GitHub Actions | **BLOCKED** | account payment/spending-limit; no CI result claimed |
| WP-FIX-01 (quote isolation) | **PARTIAL** | root cause narrowed to draft persistence; not closed |
| WP-FIX-02 (core runtime) | **VERIFIED** | 8 failures resolved with no assertion weakened |
| WP-R11 readiness | **NOT READY** | D-R11-05 open; scenarios D–L unrun; CI blocked |

## 8. Constraints honoured

No force-push, no branch deletion, no direct `main` merge. No test was removed or skipped, no assertion was
weakened, no sandbox or permission control was disabled. Unrelated working-tree changes in the primary
worktree were left untouched, and no duplicate worktree or dependency installation was created.
