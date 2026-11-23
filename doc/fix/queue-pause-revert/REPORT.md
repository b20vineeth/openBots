# WP-F07 — Queue execution control, prompt editing, checkpoint recovery and revert

**Status: Gate A (existing-implementation audit) complete. Gates B–J NOT STARTED.**
Queue pause, prompt editing, revert/discard and recovery are not implemented in this worktree; no source
file was modified. The audit below is the deliverable this turn, because the brief requires Gate A to be
completed and its gaps identified before any service is introduced.

| Item | Value |
| --- | --- |
| Repository | `openbots-dev` (`b20vineeth/openBots`) |
| Worktree | `.worktrees/OB-queue-pause-resume` (all other worktrees untouched) |
| Branch | `fix/OB-queue-pause-resume` |
| HEAD | `645147e8` (`origin/main`, fetched 2026-11-22, no newer commits) |
| Source changes | none |
| Host | Windows 11, Bun 1.4.4 |

Nothing committed, pushed or merged.

## 1. Existing implementation audit

### 1.1 Conversation execution queue — REUSE

| Piece | Path | Detail |
| --- | --- | --- |
| Durable inbox | `core/src/session/inbox.ts` (659 lines) | Every prompt is a `session_inbox` row before it is a message; `delivery` is `"steer"` or `"queue"` |
| Admission/delivery | `Session.prompt` → `session.inbox.enqueued` → projection insert; delivery publishes `session.inbox.delivered` | Per AGENTS.md: exactly one queued item delivers at an idle boundary |
| Ordering | `inbox.reorder({ ids })` with a conflict check (`InboxOrderConflict`) | Validates that ids still name queued prompts |
| Cancellation | `inbox.cancel` | No-op once delivered — this is why a *delivered* prompt needs different handling than a queued one |
| Editing a queued prompt | `inbox.update` + `app/src/session/composer/queue.ts` `mutation("edit")` | Admits a replacement, reorders, then withdraws the original; withdraws the replacement if anything fails |
| UI | `app/src/session/composer/queue-panel.tsx` (493 lines) | Collapsible list, reorder, clear, per-item remove |
| Queue model | `app/src/session/composer/queue.ts` (568 lines) | `createSessionQueue`, `queuedPromptRows`, `runningPromptRow`, `withReplacement`, `EditStash` |
| Tests | `app/src/session/composer/queue.test.ts` | Reorder, edit, withdrawal and undo paths |

`EditStash` already preserves the unrelated unsent draft while a queued prompt is being edited — the
requirement in §7 ("preserve any unrelated unsent composer draft") has an existing implementation to reuse.

### 1.2 Stop and cancellation — REUSE, with one semantic gap

- `SessionExecution.interrupt(sessionID, { resume })` (`core/src/session/execution.ts:288-307`) asks the
  coordinator to interrupt with reason `"user"`, and when `resume: true` re-delivers steering input and
  next-in-line control items **while queued prompts remain parked**.
- API: `POST /api/session/:sessionID/interrupt` (`protocol/src/groups/session.ts:739`) documents exactly that:
  "queued prompts remain parked".
- Task-level controls already exist: `session.task.action` (pause/resume/retry/cancel/skip/approve/deny) for a
  task, and plan pause/resume/cancel (`groups/session.ts:788`), plus `session.task.retry` for a checkpoint
  retry (`:915`).

So "the next queued prompt must not start after a manual stop" is *partly* true today: interruption parks the
queue, but nothing durably records that the parking was **manual**, and nothing stops the next idle boundary
or the restart path from releasing it. That is the first real gap (G1).

### 1.3 Snapshot and checkpoint infrastructure — REUSE, with coverage gaps

`core/src/snapshot.ts` (243 lines) is a real content-addressed snapshot service:

| Method | Behaviour |
| --- | --- |
| `capture()` | Returns a snapshot id for the whole worktree, or `undefined` when snapshots are unsupported/disabled |
| `diff({ from, to, paths })` | Structured per-file diffs between two captured trees |
| `restore({ files: Map<RelativePath, SnapshotID> })` | Restores **selected** project-relative paths from their tree; a path absent from its tree is removed; paths outside the map are untouched |
| `node` / `noopLayer` | Location-scoped service; a no-op layer when disabled |

Implementation notes from the source: trees live under `<global data>/snapshot/<projectId>/<Hash.fast(worktree)>`,
and the service discovers the repository through `Git.Service` (`git.repo.discover(...)`). Consequences:

- Selective, path-scoped restore already satisfies §13's prohibition on workspace-wide operations.
- **Non-Git projects have no snapshots** (`capture()` returns `undefined` when discovery fails). §12 requires
  both Git and non-Git — this is gap G2.
- Snapshots are captured at *revert* time and at message boundaries, not at prompt start, so there is no
  "baseline for this attempt" record — gap G3.

`core/src/session/revert.ts` (112 lines) uses it: `stage({ session, messageID, files })` captures the
pre-revert tree, computes the affected paths for the message, restores them, records
`session.revert { messageID, snapshot, files }`, and publishes `SessionEvent.RevertEvent.Staged`; `clear()`
undoes the staging. This is message-scoped revert — the closest existing mechanism to the brief's Revert, but
it has no task attribution, no created/deleted/renamed classification, no conflict detection and no
undo-revert of a completed revert.

### 1.4 Restart recovery — REUSE, but it conflicts with the new requirement

`core/src/session/execution/restart.ts` (285 lines) resumes a claimed turn after a server restart with a
durable per-turn attempt budget, and deliberately does **not** resume interrupted script execution. Its
constant `CONTINUE_AFTER_SERVER_RESTART` tells the model to continue.

Requirement §18 says a **manually paused** conversation must never resume automatically after a restart. Today
the restart path cannot distinguish "died mid-turn" from "the user stopped it", because the stop is not
persisted — gap G1 again, and the specific line that must consult it.

### 1.5 File Activity, To-Do, Task Replay — REUSE

| Area | Path | What exists |
| --- | --- | --- |
| File Activity | `session-ui/src/timeline/activity-projection.ts`, task evidence types `file_changed` / `file_created` (`core/src/session/task-history.ts`) | Events already carry task ids, so task-scoped file activity is derivable |
| To-Do | `core/src/session/task-store.ts`, `task-scheduler.ts`, `verification.ts` | Durable task states, evidence-based verification, per-task pause/cancel |
| Task Replay | `core/src/session/{replay,replay-timeline,replay-workspace}.ts` | Reconstructs a session from durable events; workspace replay exists |
| Audit/replay of reverts | `SessionEvent.RevertEvent` | Revert staging is already an event, so it is replayable |

### 1.6 Composer, drafts, agent and tool execution — REUSE

- Composer state and submission: `app/src/composer/{state.ts,submission-state.ts,request.ts}`; drafts persist
  through `app/src/runtime/persistence/drafts.ts`.
- Tool, script and subagent cancellation already route through Effect interruption (`core/src/job.ts`,
  `core/src/session/execution.ts`, `tool/plugin/subagent.ts`), and provider retry/fallback is bounded
  (`execution/restart.ts`, provider fallback in the runner).

## 2. Identified gaps (to be closed in Gates B–G)

| ID | Gap | Evidence | Blocks |
| --- | --- | --- | --- |
| G1 | No durable **manual pause** state per conversation; nothing prevents the next idle boundary or the restart path from releasing the queue | `restart.ts` continues automatically; `inbox` has no pause concept; queue state lives in the renderer | Gate B, G (I) |
| G2 | Snapshots require a Git repository, so non-Git projects cannot revert | `snapshot.ts` uses `git.repo.discover` and returns `undefined` otherwise | Gate D |
| G3 | No per-attempt baseline: no record of prompt → snapshot → changed/created/deleted/renamed paths → completed tools | `revert.ts` captures at revert time only | Gates D, F |
| G4 | No task-scoped rollback with attribution and conflict detection; `revert.ts` restores by message boundary | `revert.ts` `plan(...)` over message id | Gate D, E |
| G5 | No automatic continuation after discard, and no dependency-conflict evaluation before releasing the queue | no endpoint or dispatcher hook found | Gate E |
| G6 | Prompt revisions are not modelled; `inbox.update` replaces a queued item, and a delivered prompt has no revision chain | `inbox.ts`, `queue.ts` edit path | Gate C |
| G7 | The interrupted (delivered) prompt has no Resume/Edit/Revert/Discard controls; the queue panel only handles pending rows | `queue-panel.tsx` | Gate H |
| G8 | External side effects are not classified as reversible/compensable/irreversible/unknown | no such classification in the tree | Gate D |
| G9 | No undo of a completed revert | `revert.ts` has stage/clear only | Gate D |

None of these requires a duplicate queue or snapshot service; each is an extension of `session_inbox`,
`Snapshot.Service` and `SessionExecution`.

## 3. Proposed design for Gate B (persistent pause), stated so it can be reviewed before coding

1. **Durable pause flag** on the conversation: a `session_pause` row (sessionID, reason `"user"`, attempt id,
   created_at, cleared_at) written in the same transaction as an `session.paused` event, projected like every
   other session fact.
2. **Dispatch consults it.** The runner's idle boundary and `SessionRestart` both read the flag; when set, a
   queued prompt stays queued and the restart path stops instead of sending `CONTINUE_AFTER_SERVER_RESTART`.
3. **Stop is two-phase.** `interrupt` already gives `PAUSING`; the pause row is written before the interrupt is
   requested, so a crash between the two still leaves the queue paused (fail-safe direction).
4. **Resume clears it** and calls the existing `interrupt({ resume: true })` semantics or `execution.wake`,
   after restoring the attempt baseline.
5. **Attempt ids** (existing execution claim ids) are reused so late results from an old attempt cannot write
   into a newer one.

Everything else in the state table of §16 maps onto existing vocabulary: `QUEUED`/`RUNNING`/`WAITING_APPROVAL`
come from inbox and task states; `PAUSING` from the interrupt call; `BLOCKED` from the scheduler's existing
refusal status; `COMPLETED`/`FAILED`/`CANCELLED` from execution terminals.

## 4. Reused infrastructure summary

| Requirement | Reused |
| --- | --- |
| Queue and ordering | `session_inbox` + `inbox.reorder/cancel/update` |
| Stop | `SessionExecution.interrupt` + coordinator |
| Task pause/retry | `session.task.action`, `session.task.retry` |
| Snapshot, diff, selective restore | `Snapshot.Service` |
| Message-level revert and event | `SessionRevert` + `SessionEvent.RevertEvent` |
| Restart recovery | `SessionRestart` (needs the pause check) |
| Composer editing and draft safety | `queue.ts` `EditStash`, composer `submission-state` |
| To-Do | `task-store`, `task-scheduler`, `verification` |
| File Activity | activity projection + task evidence |
| Replay/history | `replay*.ts`, event log |
| Notifications | `shell/notifications`, `showToast` |

## 5. Changed source files

None. The only change in this worktree is this report.

## 6. Database and persistence changes

None applied. The proposed addition is one table (`session_pause`) plus event and projection, described in §3;
task baselines need columns or a small `session_task_baseline` table and are Gate D work.

## 7. Automated and application verification

**Not performed.** No suite was run in this worktree: it has no installed dependencies, and Gate A's purpose is
source audit. No desktop scenario (A–G) was executed, no screenshots exist, and nothing is claimed for
Windows beyond the source audit. macOS and Linux were not examined.

## 8. Acceptance criteria status

| Criterion | Status |
| --- | --- |
| Manual Stop pauses the affected conversation queue | Not implemented (design in §3, gap G1) |
| Resume continues from a verified checkpoint | Not implemented (G3) |
| Edit loads the complete prompt into the chat composer | Edit exists for queued prompts (`queue.ts`); interrupted-prompt editing not implemented (G6, G7) |
| Revised prompts resume without duplication | Not implemented |
| Revert restores task-specific changes, queue stays paused | Partially reusable (`SessionRevert`), not task-scoped (G4) |
| Discard reverts and continues the next prompt | Not implemented (G5) |
| No confirmation dialogs | Holds by default: nothing implemented |
| Unrelated files preserved | `Snapshot.restore` is path-scoped, but conflict detection is absent (G4) |
| Rollback conflicts block continuation | Not implemented |
| Pause persists across restart | Not implemented (G1, and `restart.ts` currently does the opposite) |
| File Activity, To-Do, Replay stay synchronized | Reusable, not wired |
| All mandatory automated tests pass | Not written |
| Real application behaviour verified with screenshots | Not performed |

## 9. Release readiness

**Not ready.** Gate A is complete; B–J are untouched. The honest next step is to implement Gate B (persistent
pause) and Gate C (complete prompt editing) first, because G1 blocks restart correctness and G6 blocks Edit,
then D–F, and only then the UI and verification gates.

---

# WP-R07 — re-verification on `main@14392ffa`

The Gate A audit above was written against `645147e8`. This pass fast-forwarded
`fix/OB-queue-pause-resume` to `main@14392ffa` (15 commits later, including WP-R03…R06) and re-checked every gap against the
current tree, because three work packages landed in between.

## Result: all nine Gate A gaps still reproduce

| Gate A gap | Verified on `main@14392ffa` |
| --- | --- |
| G1 no durable manual pause | `grep -rn "session_pause\|SessionPaused\|\"session.paused\"" packages/schema/src packages/core/src` → no matches |
| G2 Git-only snapshots | `snapshot.ts:92-93` — `git.repo.discover(...)` then `"Project is not a Git repository"` |
| G3 no per-attempt baseline | `revert.ts` still plans at revert time |
| G4 no task-scoped rollback / conflicts | `Snapshot.restore` path-scoped, no expected-state comparison |
| G5 no discard / dependency gate | no endpoint, no dispatcher hook |
| G6 no prompt revisions | `inbox.update` + `EditStash` cover queued rows only |
| G7 no interrupted-task controls | `queue-panel.tsx` handles pending rows; comment at :224 |
| G8 no side-effect classification | no reversibility vocabulary in `core` or `schema` |
| G9 no undo | `SessionRevert` apply/clear only |

Restart still continues unconditionally: `core/src/session/execution/restart.ts:105` publishes
`CONTINUE_AFTER_SERVER_RESTART`.

## What this pass delivered

Documentation only: thirteen documents in `doc/fix/queue-pause-revert/` recording the state model, the pause/resume
lifecycle, prompt revision design, checkpoint architecture, rollback security, external side effects, non-Git recovery, crash
recovery status, UI verification status, test evidence, the QR tracker and readiness — plus this re-verification.

**No product code changed.** No suite was run, because nothing new was implemented to verify; the mandatory matrix (Q01–Q30)
and the 460 proposed stress cycles are **0 executed**.

## Verdict

**BLOCKED.** QR-01 (durable pause) is the keystone: it needs a migration, an event pair, a projection, a service method, an API
route, a client method and two dispatch gates. Implementing it partially — or implementing UI against renderer-only state —
would produce a pause the backend ignores, which is worse than the current deterministic auto-continue. The remaining gaps
depend on it or on the checkpoint work that follows.

Merge posture: documentation-only, safe to merge as a record; it does not deliver the feature.
