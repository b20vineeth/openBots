# Pause and resume lifecycle — WP-R07

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`. Captured 2026-11-23.

## 1. Current Stop behaviour (verified)

Stop calls `SessionExecution.interrupt`, which interrupts the active fiber: model streaming ends, tool effects are
interrupted, subagents are cancelled through the same Effect scope, and the message records
`outcome: "interrupted"` with `session.execution.interrupted`. Queued inbox rows are untouched.

What happens next is the defect: with no pause, the coordinator's idle boundary delivers **the next queued prompt**, and after a
backend restart `restart.ts:105` publishes `CONTINUE_AFTER_SERVER_RESTART`. So Stop today is "skip this task", not "pause
the conversation".

## 2. Required lifecycle (Gate B)

| Step | Action | Failure direction |
| --- | --- | --- |
| 1 | Persist `session_pause` row + `session.paused` event | if this fails, do not interrupt — the task keeps running rather than the queue silently continuing |
| 2 | `interrupt` the active execution | idempotent: repeated Stop finds `PAUSING` and returns |
| 3 | Cancel tools, subagents, approvals, owned subprocesses | covered by the existing interruption scope |
| 4 | Record interruption status, keep evidence | existing events |
| 5 | Leave queued rows pending | unchanged |

Resume: validate project authorization and tool permissions, load the attempt baseline (see `CHECKPOINT-ARCHITECTURE.md`),
clear the pause **only after** the resumption is accepted, then wake execution. If safe continuation is impossible, keep the
pause and report the blocker.

## 3. What must not release the pause

Idle dispatch, application restart, backend restart, subagent completion, provider retry/fallback, a newly queued message,
and a second window calling anything other than Resume/Discard. Each of these is a separate code path in this codebase
(coordinator idle boundary, `restart.ts`, subagent completion in `tool/plugin/subagent.ts`, provider fallback in the
runner), which is why the flag has to be read at the dispatch boundary rather than patched into one caller.

## 4. Verified today

- Interruption itself works (existing behaviour, exercised by WP-R04's subagent-cancellation work).
- Nothing pauses: no `session_pause`, no `session.paused`, no gate in `restart.ts` (line 105 continues unconditionally).
- Rapid repeated Stop: `interrupt` is idempotent by construction, but no test asserts the second Stop leaves the queue paused.
