# Checkpoint architecture — WP-R07

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`. Captured 2026-11-23.

## 1. Existing snapshot infrastructure

`packages/core/src/snapshot.ts` maintains a shadow Git repository per project under
`<global data>/snapshot/<projectID>/<hash(worktree)>` and exposes capture / diff / selective restore. It is the right
storage engine: it already preserves staged, unstaged and untracked state without touching the user's repository.

## 2. The two coverage gaps (verified)

| Gap | Evidence |
| --- | --- |
| Git is mandatory | `snapshot.ts:92-93` — `git.repo.discover(...)`; if it returns nothing the service throws `Project is not a Git repository` |
| No per-attempt baseline | `revert.ts` computes its plan at revert time from messages, not from a recorded pre-task state; there is no `(task, attempt)` → baseline record, no completed-tool list, no created/modified/deleted/renamed set |

## 3. Required record per execution attempt

Before the first file-changing operation of an attempt, capture:

- task id, attempt id (existing execution claim id), project id, workspace root;
- for each path the attempt may touch: existence, content hash, original content (by reference to the shadow repository, not
  copied);
- afterwards: created / modified / deleted / renamed paths, completed tool invocations, external operation references.

Storage rule: reuse the shadow repository objects; the database row holds identifiers and hashes only. A full workspace copy
per attempt is explicitly not acceptable.

## 4. Why it is not implemented here

The baseline needs a schema addition plus capture hooks in the tool-execution path (where file changes are already observed for
File Activity), and the non-Git path needs a fallback store. Both are Gate D. Implementing capture without the rollback
consumer, or rollback without capture, would ship a feature that cannot be verified end to end.
