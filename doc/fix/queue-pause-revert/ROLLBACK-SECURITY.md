# Rollback security and conflicts — WP-R07

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`. Captured 2026-11-23.

## 1. Today's restore path

`SessionRevert` plans a restore by message boundary and applies it through `Snapshot.restore`, which is path-scoped: it
restores only the paths in the plan. It does **not** compare the current workspace against an expected post-task state, so a
file the user edited after the task finished would be overwritten by the restore.

## 2. Required conflict checks before any restore

| Check | Why |
| --- | --- |
| current hash ≠ expected task-produced hash | user, IDE or another agent changed the file after the attempt |
| path created after the attempt | a task-created file that now has user content |
| delete vs rename collision | two attempts touched the same path |
| symlink or permission change | restore would silently change link target or mode |
| workspace root moved | baseline paths no longer resolve |
| missing baseline | cannot prove ownership |

On conflict: skip that path, report it, keep the pause, retain evidence. Never report "reverted" when a path was skipped.

## 3. Attribution rule

Changes are attributed per attempt from recorded file observations (File Activity already sees them). Anything the recorder
cannot attribute confidently is marked **uncertain** and excluded from automatic rollback — a property the current
message-boundary plan does not have, which is why "revert everything since message N" is unsafe today.

## 4. Authorization

Rollback must re-check project authorization at apply time (the project may have been removed or reassigned during the
attempt), and must refuse paths outside the workspace root. Download/upload and browser-side effects are out of scope for
file restore and are handled in `EXTERNAL-SIDE-EFFECTS.md`.

## 5. Status

Not implemented. No restore path was changed in this pass: a conflict check that only covers some operations would give a
false sense of safety for the destructive case.
