# Queue and execution state model — WP-R07

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`. Captured 2026-11-23.

## 1. What exists today (verified on `main`)

| Layer | State vocabulary | Location |
| --- | --- | --- |
| Queue | `session_inbox` rows: pending → delivered | `packages/schema`, `core/src/session/inbox` |
| Execution | claim held / released; `session.execution.interrupted` event | `core/src/session/execution.ts`, `schema/src/session-event.ts:286` |
| Message | `outcome: "succeeded" \| "failed" \| "interrupted"` | `schema/src/session-message.ts:295`, `schema/src/session.ts:47` |
| Interrupt | `SessionExecution.interrupt` (PAUSING semantics in the coordinator) | `core/src/session/execution.ts` |
| Restart | synthetic `CONTINUE_AFTER_SERVER_RESTART` turn | `core/src/session/execution/restart.ts:105` |
| Task | `session.task.action`, `session.task.retry` | task store / scheduler |

**There is no conversation-level pause.** `grep -rn "session_pause|SessionPaused|\"session.paused\"" packages/schema/src packages/core/src`
returns nothing, and the only `paused` occurrences in the app are a scheduler filter (`project-first/section-nav.tsx:68`) and a
schedule command (`composer/schedule-command.test.ts`).

## 2. Required vocabulary vs current

| Required state | Representable today | Note |
| --- | --- | --- |
| Queued | yes | inbox pending row |
| Running | yes | execution claim |
| Waiting for approval | yes | permission service |
| Stopping | partial | interrupt requested; no durable marker |
| Interrupted | yes | message outcome + event |
| **Paused (conversation)** | **no** | nothing prevents the next idle dispatch |
| Resuming | no | — |
| Reverting / Reverted / Partially reverted | no | `SessionRevert` has one-shot behaviour only |
| Discarded | no | — |
| Completed / Failed / Blocked | yes | execution terminals, scheduler refusal |

## 3. Minimal model this work package needs

Conversation-level pause must live beside the session aggregate, not in the renderer:

```
session_pause(id, session_id, reason, attempt_id, created_at, cleared_at)
```

- Written **before** the interrupt is requested, so a crash between the two leaves the queue paused (fail-safe).
- Cleared only by an explicit user action (Resume start / Discard completion).
- Read by exactly two places: the idle-dispatch boundary in the execution coordinator, and `SessionRestart` before it
  publishes `CONTINUE_AFTER_SERVER_RESTART`.

Task-level status (`interrupted`, `reverted`, `discarded`) stays on the task/message records; the pause is a property of the
conversation, and mixing the two is what produces contradictory states.

## 4. Why nothing was implemented in this pass

Adding this table means a drizzle migration, a new `session.paused`/`session.resumed` event pair, a projector, a service
method, an API route, a client method, and two dispatch gates — plus keeping the session-core suites green. That is Gate B in
full. A partial version (event without projection, or a gate without durability) would leave a state machine that looks
paused in one window and runs in another, which is worse than the current deterministic auto-continue.
