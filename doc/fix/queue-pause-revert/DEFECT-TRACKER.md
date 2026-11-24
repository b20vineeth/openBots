# WP-R07 defect tracker — queue pause, prompt editing, rollback

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`, worktree `.worktrees/OB-queue-pause-resume`.
Open = confirmed against current source, not implemented. Partially reused = an existing component covers part of it.

| ID | Requirement | Status | Current evidence |
| --- | --- | --- | --- |
| QR-01 | Durable manual conversation pause | **Open** | no `session_pause` / `session.paused` anywhere in `schema` or `core` |
| QR-02 | Non-Git workspace rollback | **Open** | `snapshot.ts:92-93` throws `Project is not a Git repository` |
| QR-03 | Per-execution checkpoint | **Open** | `revert.ts` plans at revert time; no `(task, attempt)` baseline record |
| QR-04 | Task-specific file attribution | **Open** | no per-attempt created/modified/deleted/renamed set; File Activity observes but does not attribute to an attempt |
| QR-05 | Rollback conflict protection | **Open** | `Snapshot.restore` is path-scoped but compares nothing against an expected post-task state |
| QR-06 | Discard and automatic queue continuation | **Open** | no discard endpoint; no dependency evaluation before releasing the queue |
| QR-07 | Original prompt revision tracking | **Open** | `inbox.update`/`EditStash` cover queued rows only; delivered prompt has no revision chain |
| QR-08 | Resume / Edit / Revert / Discard controls | **Open** | `queue-panel.tsx` handles pending rows; comment at :224 notes delivered work is unhandled |
| QR-09 | External side-effect classification | **Open** | no reversibility model in tool metadata |
| QR-10 | Undo task rollback | **Implemented** | committed revert keeps `session_revert_undo`; `session.revert.undo` refuses later edits and restores the pre-revert capture; real-file tests in `packages/core/test/session-revert.test.ts` |
| QR-11 | Pause persistence after restart | **Open** | `execution/restart.ts:105` publishes `CONTINUE_AFTER_SERVER_RESTART` unconditionally |
| QR-12 | Parent-child execution cancellation | **Partially reused** | interruption propagates through the Effect scope (subagent/tool/script cancellation exist); no test asserts a paused parent keeps a subagent from resuming work |

## Reused infrastructure (not to be duplicated)

`session_inbox` + `inbox.reorder/cancel/update`; `SessionExecution.interrupt`; `session.task.action` / `session.task.retry`;
`Snapshot.Service` (shadow Git repository); `SessionRevert` + `SessionEvent.RevertEvent`; `SessionRestart`; composer state and
drafts; To-Do task store; File Activity projection; replay/history; notifications.

## Exit criteria for closing QR-01 first

1. `session_pause` row written before the interrupt, cleared only by an explicit user action.
2. Coordinator idle boundary and `SessionRestart` both consult it.
3. A restart with a paused conversation performs zero turns.
4. Tests: pause survives a real backend restart; a queued prompt is not delivered while paused; subagent completion, provider
   retry and new enqueues do not release it.
