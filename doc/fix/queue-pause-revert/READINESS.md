# Readiness — WP-R07

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`. Captured 2026-11-23.

**Decision: BLOCKED.** None of the twelve required capabilities exists in the current source, and this pass added no product
code. The audit now reflects `main@14392ffa` rather than the original `645147e8`.

## Acceptance criteria (§33)

| Criterion | State |
| --- | --- |
| Stop reliably pauses the conversation | **no** — Stop interrupts, then the next idle boundary delivers the next queued prompt |
| Remaining tasks do not execute while paused | **no** — nothing is paused |
| Pause state survives application restart | **no** — no pause state exists |
| Resume continues from a valid checkpoint | **no** — no per-attempt checkpoint |
| Complete original prompt can be edited | **no** — only queued rows are editable |
| Prompt revisions are persisted | **no** |
| Task-specific file rollback works | **no** — `SessionRevert` is message-scoped |
| Git and non-Git workspaces supported | **no** — Git is mandatory (`snapshot.ts:92`) |
| Unrelated user changes preserved | **unverified** — restore is path-scoped but has no conflict check |
| Rollback conflicts detected | **no** |
| Undo rollback safe | **no** |
| Revert keeps the conversation paused | **no** |
| Discard safely continues the next eligible task | **no** |
| External side effects protected | **no** — no classification exists |
| Existing task dependencies respected | **partial** — the scheduler enforces dependencies for normal dispatch; the discard path does not exist |
| Mandatory crash recovery tests pass | **not run** |
| Production UI verification passes | **not run** — no controls exist |
| No unresolved P0 execution-control defects | **no** — twelve open |

## Why this pass stopped at verification

The first deliverable (QR-01) is a durable conversation-level state: a migration, an event pair, a projection, a service
method, an API route, a client method, and two dispatch gates (coordinator idle boundary, restart). A partial version produces
a pause that one window honours and another ignores. The honest prerequisite is a focused Gate B implementation with its own
verification, not the tail end of a documentation pass.

## Ordered next steps

1. **Gate B — durable pause** (`QR-01`, `QR-11`), the only change that makes Stop mean "pause". Exit criteria in
   `DEFECT-TRACKER.md`.
2. **Gate C — prompt revision** (`QR-07`), because Edit depends on it and the composer already exists.
3. **Gate D — per-attempt checkpoint + attribution** (`QR-03`, `QR-04`, `QR-09`), Git first, non-Git next.
4. **Gate E — task rollback with conflict detection and undo** (`QR-05`, `QR-10`).
5. **Gate F — discard + dependency-aware continuation** (`QR-06`).
6. **Gate G/H — controls and paused queue UI** (`QR-08`), then crash recovery and the 30-scenario matrix.

Nothing in this branch changes runtime behaviour; it is safe to merge as a record, but merging it does not deliver the feature.
