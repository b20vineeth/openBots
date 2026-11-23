# WP-R07 — conversation and task lifecycle

Branch `fix/OB-queue-hold`, base `origin/main@a7150b85`. Host Windows 11 x64, Bun 1.4.4.
Captured 2026-11-23. **This package is not complete.** Stage 1's foundational requirement (QR-01) is
implemented, tested and delivered; Stages 2–6 are not started.

## 1. What was built: QR-01 durable conversation queue hold

Before this change nothing remembered a stop. `SessionExecution.interrupt` stopped the active turn, and
`SessionRestart.resumeSuspendedSessions` then resumed **every** suspended Session on the next boot — the
unconditional queue restart the brief calls out. A conversation a person stopped came back by itself.

The hold is now a durable fact rather than a renderer flag:

- **Event** — `SessionEvent.QueueHeld` (`session.queue.held`, `{ sessionID, held }`), a durable session event, so
  the hold is part of the same ordered aggregate every other session fact is projected from.
- **Persistence** — `session_v2.queue_held`, added by the generated migration
  `20261123052356_loud_rafael_vega` (`schema.gen.ts` / `migration.gen.ts` regenerated with
  `bun run migration` in `packages/core`).
- **Projection** — `packages/core/src/session/projector.ts` sets the column from the event and leaves
  `time_updated` alone, the same convention the claim bookkeeping uses.
- **Write path** — `Session.Service.hold(sessionID, held)`. Idempotent: publishing the state it already has
  records no new fact. Unknown sessions produce `Session.NotFoundError`.
- **Read path** — `SessionStore.queueHeld(sessionID)`, the single durable answer every dispatch path consults.
- **Enforcement (server-side, both dispatch paths)**
  - `SessionExecution.drain` returns before running the runner when the queue is held, so a step boundary cannot
    promote the next queued item.
  - `SessionExecution.wake` does not schedule an execution at all while held, so queued work stays durable and
    untouched.
  - `SessionRestart.resumeSuspendedSessions` skips held Sessions: no resume counting, no "server restarted"
    notice, no drain — the claim stays for a later boot.
- **API** — `POST /api/session/:sessionID/queue` with `{ held: boolean }` (`session.queue`), access-middleware
  only, `204` on success, `SessionNotFoundError` for an unknown session. Client types regenerated with
  `bun run generate`.

### Why the gate lives in the backend

The brief requires that pause and cancellation be idempotent and that queue state be enforced server-side.
Both dispatch entries (`wake`, `drain`) now read the durable column, so a second client, a stale renderer or a
restart-specific path cannot restart a stopped conversation. No in-memory or renderer flag participates.

## 2. Verification

| Command (package directory) | Result |
|---|---|
| `packages/core`: `bun test test/session-execution.test.ts test/v1-migration.test.ts test/session-inbox-reorder.test.ts` | **89 pass, 0 fail** |
| `packages/protocol`: `bun check --no-script` | no type errors |
| `packages/server`: `bun check --no-script` | no type errors |
| repo root: `bun run check` | **34/34 tasks successful**, 0 type errors |

Two new tests in `packages/core/test/session-execution.test.ts` (`describe("conversation queue hold")`):

1. *refuses to dispatch queued work while the hold is durable* — holding records the durable state, repeating
   it changes nothing, `wake` schedules nothing and leaves no claim, and releasing the hold admits the work that
   stayed queued.
2. *keeps a held conversation paused across restart recovery* — in one sweep the held Session is neither resumed
   nor sent a restart notice and keeps its claim, while the unheld Session resumes exactly once.

No existing test was weakened or skipped; `session-execution.test.ts` still passes all of its recovery,
interrupt-continuation and concurrency-governor cases unchanged.

## 3. Requirement status

| ID | State |
|---|---|
| QR-01 persistent conversation pause | **Implemented** (durable hold, server-side enforcement, API) |
| QR-11 restart enforcement | **Partially** — the hold governs recovery now; checkpoint references and abandoned-execution reconciliation are unchanged |
| QR-12 safe execution cancellation | Existing cancellation reused; no new work in this package |
| QR-02 snapshot support for non-Git projects | Not started |
| QR-03 per-execution checkpoints | Not started |
| QR-04 per-execution file change tracking | Not started |
| QR-05 rollback conflict detection | Not started |
| QR-06 discard task and continue queue | Not started |
| QR-07 edit original prompt | Not started |
| QR-08 recovery controls (Resume/Edit/Revert/Retry/Cancel) | Not started — the API exists, the UI does not |
| QR-09 reversible/irreversible classification | Not started |
| QR-10 undo rollback | Not started |

## 4. What was not executed

- Stress programme (§28): **0 of 460 iterations**. No stop/resume loop, no concurrent stop-and-dispatch loop, no
  restart-with-paused-queue repetition.
- Real application verification (§29): the desktop application was not launched for this package; no screenshots.
  Stop does not yet surface a paused state in the UI, so the §29 workflow cannot be walked end to end.
- Packaged Windows (QT-48) and macOS (QT-49): **blocked** — no packaged artefacts and no macOS host.
- Rollback, snapshot, checkpoint, replay, File Activity and To-Do integration scenarios: not implemented, so not run.

## 5. Next, in dependency order

1. Renderer: replace the stop button's fire-and-forget interrupt with `POST …/queue {held:true}` followed by the
   interrupt, and show the paused state with the §13 controls. Until then the hold is reachable only through the
   API.
2. Stage 2: snapshot/checkpoint (QR-02…QR-04) on the existing `Snapshot.Service` and shadow Git.
3. Stage 3: rollback preview and conflict detection (QR-05, QR-09, QR-10).
4. Stage 1 leftovers: audit every remaining dispatch entry (scheduled work, background job starts, subagent
   recovery) for the same hold check, then write the stress loops.
