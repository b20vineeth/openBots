# WP-R07 continuation — undo a committed revert

Branch `feature/OB-task-lifecycle`, base `origin/main@9c1add58`, worktree `.w/r09f`. Host Windows 11
x64, Bun 1.4.4. Captured 2026-11-24.

## 1. Confirmed gap

A staged revert could be cleared, but **committing it was terminal**: `SessionRevert.commit` published
only `{ sessionID, to }`, the projector dropped the boundary messages and cleared `session_v2.revert`,
and the pre-revert capture survived only in the event stream. There was no durable undo record and no
way to compare the workspace with the tree the rollback produced.

## 2. Implemented

- **Stage records the post-revert tree.** `SessionRevert.stage` already captured the project after
  restoring files for its reverse diff. It now keeps that capture as optional `revert.result`, while
  the project location is already open. Commit therefore stays a pure state change and does not
  acquire a Location (the existing ownership regression test still passes).
- **Commit keeps an undo record.** `RevertEvent.Committed` now carries optional
  `undo: { revert, result }`. The projector writes it to the new `session_revert_undo` table in the
  same projection as the message removal. `session_revert_undo` cascades with its session.
- **Undo is conditional on an unchanged workspace.** `SessionRevert.undo` reads the undo record,
  captures the current tree, and diffs only the files the revert touched between the recorded
  post-revert tree and the current tree. Any difference becomes `Session.RevertConflictError` with
  the affected paths; nothing is restored. Otherwise it restores those files from the pre-revert
  capture, deletes the undo row, and publishes `RevertEvent.Cleared` so a second undo is a no-op.
- **API and client.** `POST /api/session/:sessionID/revert/undo` returns the restored project-relative
  paths. A conflict maps to the existing `ConflictError` (HTTP 409) with the paths in the message.
  Generated client files were produced with `bun run generate`; none were edited by hand.
- **Desktop command.** The existing chat composer gets `Undo revert` (`/undo-revert`), which calls the
  endpoint and leaves the conversation queue alone. It reuses the existing chat command surface and
  does not add a modal or another revert system.

No new queue, snapshot store, database or Git reset was introduced. The undo uses the same shadow-Git
`Snapshot.restore` and only the affected paths.

## 3. Verification performed

| Command (directory) | Result |
| --- | --- |
| `packages/core`: `bun check --no-script -b -p tsconfig.tests.json` | no type errors (2,150 files, 2 projects) |
| `packages/core`: `bun test test/session-revert.test.ts` | **4 pass, 0 fail** |
| `packages/core`: `bun test test/session-revert.test.ts test/session-owned.test.ts test/session-projector.test.ts test/session-prompt.test.ts` | **92 pass, 0 fail** |
| `packages/app`: `bun run typecheck` | no type errors (1,781 files) |
| `packages/server`: `bun run typecheck` | no type errors (1,611 files, 2 projects) |
| `packages/client`: `bun run typecheck` | no type errors (199 files) |
| `packages/client`: `bun run generate` | exit 0 |

New real-file tests:

1. A task writes two files; reverting only `first.txt` and committing restores its pre-task content.
   Undo restores the task's `first.txt` content, leaves the untouched `second.txt` alone, clears the
   staged state, and a second undo returns no files.
2. A committed revert is followed by a manual edit to the affected file. Undo returns
   `Session.RevertConflictError` naming `first.txt`, and the manual content is still on disk.

The existing selective revert and rename tests still pass unchanged. No assertion was weakened or
skipped.

## 4. Remaining limits

- **The conflict check protects undo, not the initial selective revert.** Staging still has no
  preview/confirmation against edits made after the task. QR-05 remains open for that reason.
- **No Electron workflow exercises Undo revert yet.** The command is typechecked and the core/API path
  has real-file tests; a production-Electron spec for commit → undo → conflict remains to be added.
- **Auto-commit on a newly submitted prompt has no undo record.** Explicit commit captures `result`;
  the prompt/compaction auto-commit paths intentionally do not acquire a Location just to make a
  rollback reversible after new work starts.
- **macOS** — no host; BLOCKED.
- Full WP-R07 acceptance still requires checkpoint recovery, prompt revision history, File Activity
  attribution, external side-effect tracking and the scenario E/F/G/J Electron workflows. This change
  closes QR-10 only.

## 5. Storage impact

One row per committed revert in `session_revert_undo`, holding two snapshot IDs and the existing
reverse file diff. Snapshot content is stored in the existing shadow-Git object store and is shared
with the captures already taken by the task; no workspace copy is created. The row is removed on undo
and cascades when the session is deleted.
