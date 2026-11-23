# Crash and restart recovery — WP-R07

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`. Captured 2026-11-23.

## 1. Result: NOT EXECUTED

No pause, checkpoint, rollback or discard exists (see `QUEUE-STATE-MODEL.md` §1), so there is no state for a crash to
recover. Every scenario in §26 depends on Gate B–D.

| Scenario | State |
| --- | --- |
| Restart while paused | not applicable — nothing pauses |
| Restart while stopping | not run |
| Restart while reverting | not applicable — no task revert |
| Restart while discarding | not applicable |
| Restart while editing a prompt | not run |
| Restart during automatic queue continuation | not run |
| Backend crash during checkpoint creation | not applicable |
| Backend crash during rollback | not applicable |
| Backend crash during resume | not applicable |

## 2. What the restart path does today

`core/src/session/execution/restart.ts` resumes claimed top-level sessions and, at line 105, publishes a synthetic
`CONTINUE_AFTER_SERVER_RESTART` turn. That is deliberate recovery for a crashed run, and it is exactly the mechanism that must
learn about the pause flag: today a restart after Stop continues the queue.

## 3. Required verification once Gate B lands

1. Pause, kill the backend process (real termination, not a mocked abort), restart: queue must still be paused.
2. Stop mid-stream, kill, restart: message outcome `interrupted`, no new turn, queued rows intact.
3. Rollback interrupted mid-apply: journal must make the second apply a no-op or a resume, never a double restore.
4. Discard interrupted after revert but before release: discard must not run twice, and the pause must be released once.

Each of these needs process-level termination; an in-process interruption proves nothing about durability.
