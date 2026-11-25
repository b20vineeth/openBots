# WP-FIX-05 — multi-agent execution, task lifecycle, queue, checkpoints and revert

Windows 11 x64, 2026-11-24. Every result below was produced on this host in this pass. Statuses were
not upgraded from code inspection: where only source and unit tests exist, that is what the report says.

## 1. Baseline and branch

| Item | Value |
|---|---|
| Verified baseline | `origin/main` = `75f02cc7` |
| Branch | `fix/OB-fix-03-extension-runtime` (corrective branch for PR #181's stale-head merge) |
| Worktree | `.worktrees/OB-r11-fix` — reused; no new worktree, no dependency install |
| PR | #183 — https://github.com/b20vineeth/openBots/pull/183 |

Reports reviewed: WP-FIX-01/02 (integration gaps), `WP-FIX-03-REPORT.md` (extension runtime and launcher),
`WP-FIX-04-REPORT.md` (production sandbox and build verification), `DEFECT-TRACKER.md`,
`R11-FEATURE-INVENTORY.md`, plus the multi-agent, lifecycle and revert documentation under
`doc/fix/task-agent-sdk-lifecycle/`.

## 2. Existing components reused

| Area | Source | Tests |
|---|---|---|
| Agent registry and management | `core/src/agent.ts`, `agent-management.ts`, `session/agent-defaults` | `agent.test.ts`, `agent-management.test.ts` |
| Agent selection | `core/src/agent-selection.ts`, `builtin-agent.ts` | `agent-selection.test.ts` |
| Delegation / subagents | `core/src/delegation.ts`, `tool/plugin/subagent`, `session/runner/*` | `delegation.test.ts`, `tool-subagent.test.ts`, `subagent-lifetime.test.ts` |
| Provider health, routing, fallback | `provider-health.ts`, `session/runner/*`, `session-runner-*.test.ts` | `session-runner-routing.test.ts`, `session-runner-fallback.test.ts`, `provider-health.test.ts` |
| Task plan, graph, scheduler | `session/task-scheduler.ts` (`paused`, `resume`, per-task `hold`, `waiting_for_approval`), `task-store.ts` (705 lines: plans, edges, attempts, evidence, revisions, timeline) | `task-scheduler*.test.ts`, `task-store.test.ts`, `task-lifecycle.test.ts` |
| Conversation queue | `session/inbox` routes (`/inbox` enqueue/edit/remove), `task-control.ts` | `session-inbox-reorder.test.ts`, queue Electron suite |
| Checkpoints / replay | `session-checkpoint-transport.test.ts`, `replay*.test.ts`, `state-replay.test.ts` | pass |
| Revert / undo | `session/revert.ts` (`stage`, `clear`, `commit`, `undo`), `/api/session/:id/revert{,/stage,/commit,/undo}` | `session-revert.test.ts` |
| Verification | `session/verification.ts`, `verification` builtin agent (WP-FIX-04 scope) | `plan-verification.test.ts` |

No second queue, checkpoint store, task engine, agent runtime or verification engine was added.

## 3. Confirmed defects

**D-R11-15 — the production queue suite could not run at all.** Three stale assumptions, each fixed at the
fixture, none by weakening an assertion:

1. The suite created its project through the dialog only. The product now refuses `New chat in …` with
   *Project Folder Required* until the project has a workspace folder, so the composer never appeared.
   Fixed by seeding the project with a real root (`createProjectAt`).
2. The suite typed and submitted through its own helpers, skipping the harness's fixture-model guard. A
   draft that silently fell back to a real provider accepted text and never started a turn, and the
   failure surfaced 60 s later as a missing control. Fixed by typing through `app.type`/`app.send`, which
   prove the composer is wired to the fixture.
3. A finished checklist collapses (`data-open="false"`); its tasks exist only once expanded, so
   `toContainText` on the collapsed panel could not pass. Fixed by expanding it first.

The product was correct in all three cases. This is test drift from the redesign, not a regression.

## 4. Results

### 4.1 Multi-agent and lifecycle regression (core)

```
bun test test/task-*.test.ts test/session-inbox-reorder.test.ts test/session-revert.test.ts \
         test/session-checkpoint-transport.test.ts test/session-runner-retry.test.ts \
         test/replay*.test.ts test/plan-verification.test.ts test/multi-agent-plan.test.ts
158 pass, 0 fail, 19 files, 57.8s
```

```
bun test test/agent.test.ts test/multi-agent-plan.test.ts test/session-checkpoint-transport.test.ts \
         test/session-revert.test.ts test/session-runner-fallback.test.ts \
         test/session-runner-routing.test.ts test/subagent-lifetime.test.ts test/tool-subagent.test.ts
70 pass, 0 fail, 9 files, 58.1s
```

### 4.2 Conversation queue in the production application

`npx playwright test --config e2e/queue/playwright.config.ts` → **6 passed, 0 failed, exit 0, 41.8 s**

| Test | Result |
|---|---|
| queued prompts and their order survive a restart | pass, 12.6 s |
| two queued prompts run FIFO behind a running turn and report status | pass, 4.4 s |
| queued prompts can be edited and removed before they run | pass, 2.5 s |
| stopping the running prompt leaves the queue parked | pass, 3.7 s |
| the plan belongs to the queued complex request, not the simple one | pass, 7.8 s |
| each conversation keeps its own queue when switching | pass, 2.5 s |

Evidence: `doc/audit/screenshots/queue/` (1.6 MB, all iteration runs retained).

Previously verified on this branch and not re-run here: plan/To-Do suite 10/10, File Activity suite 5/5.

## 5. Status

- **Conversation queue, queue hold after stop, queue persistence across restart, per-conversation
  isolation, To-Do association: VERIFIED** in the production application.
- **Task lifecycle, dependency graph, attempts, pauses at plan level, checkpoints, replay, revert/undo
  primitives: PARTIAL** — 158 passing suites and complete source, but no production E2E for pause/resume,
  retry, selective revert, revert conflict, undo revert, crash recovery or cross-project isolation in this
  pass.
- **Agent Management, intelligent agent/model routing, provider fallback, multi-agent collaboration:
  PARTIAL** — implemented with passing suites; not exercised end-to-end in this pass.
- **Agent Task Replay (P1): DEFERRED** — historical and execution replay exist in source
  (`replay*.ts`) with unit coverage; no production replay E2E.
- **macOS: BLOCKED** — no host.
- **GitHub Actions: BLOCKED** by the account's payment/spending limit, separately from local results.

## 6. Performance and storage

| Item | Value |
|---|---|
| Queue Electron suite | 41.8 s for six scenarios (shared launch, restart scenario 12.6 s) |
| Core lifecycle suites | 158 tests in 57.8 s |
| Queue evidence | 1.6 MB under `doc/audit/screenshots/queue` |
| New dependencies / worktrees / Electron copies | none |
| Changed product source | none — one E2E spec |

## 7. Remaining blockers

macOS host; packaged/signed runtime; Java/Spring fixtures for real multi-agent implementation runs;
live-provider verification (deliberately not run: it would incur paid usage); GitHub Actions billing.
