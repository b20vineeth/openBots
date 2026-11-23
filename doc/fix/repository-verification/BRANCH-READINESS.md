# Branch readiness — WP-R01

Audited against `origin/main` = `397d35dac7b963c1a8ab78a6617302d950de126b` (merge of PR #144), fetched
2026-11-22. Branch facts come from `git rev-list --count origin/main..<branch>` and
`git merge-base --is-ancestor <branch> origin/main`.

## 1. Finding

Every branch named in the work package is already an **ancestor of `origin/main`** and has **0 commits
ahead** of it. Four were merged directly (PRs #138, #141, #142, #143, #144). Three
(`fix/OB-sandbox-drive-lifecycle`, `fix/OB-queue-pause-resume`, `docs/OB-gate-a-extension-audit`) point at
merge commits that are themselves on `main`, so their own work landed through sibling PRs
(`fix/OB-runtime-acceptance`, `feature/OB-automated-screenshots`) and the branch pointer no longer carries a
unique diff.

Consequences:

- There is nothing to merge and no branch-specific conflict to resolve: `git diff origin/main...<branch>`
  is empty for all seven.
- A branch-specific test run cannot attribute a failure to that branch, because the branch has no code that
  `origin/main` lacks. Its verification evidence is the `origin/main` run recorded in `TEST-EVIDENCE.md`.
- No branch was merged, rebased or deleted by WP-R01.

## 2. Matrix

| Branch | HEAD | Remote status | Implementation | Unit tests | Integration | Security | Desktop E2E | Packaged | Conflicts | Blockers | Merge readiness |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `fix/OB-sandbox-drive-lifecycle` | `81e6eff9` | merged, 14 behind, **remote branch deleted** (local only) | complete in `main` via PR #138 | covered by `main` run | covered by `main` run | covered by `main` run | not run (no Electron e2e browsers) | BLOCKED (no artifact) | none (empty diff) | host prerequisites (ENV-02/03/05) | already merged; no action |
| `fix/OB-script-approval-lifecycle` | `da9eba99` | merged, 8 behind, local = remote | complete in `main` via PR #143 | covered by `main` run | covered by `main` run | covered by `main` run | not run | BLOCKED | none (empty diff) | host prerequisites | already merged; no action |
| `fix/OB-packaged-startup` | `6bdf2ea1` | merged, 8 behind, local = remote | complete in `main` via PR #142 | covered by `main` run | covered by `main` run | covered by `main` run | not run | BLOCKED (no packaged artifact) | none (empty diff) | needs `package:win` to verify packaged startup | already merged; packaged proof outstanding |
| `fix/OB-browser-auth` | `4b05bfba` | merged, 1 behind, local = remote | complete in `main` via PR #144 | covered by `main` run | covered by `main` run | covered by `main` run | not run | BLOCKED | none (empty diff) | browser suites need a launchable app | already merged; no action |
| `fix/OB-task-sdk-lifecycle` | `f98c8989` | merged, 8 behind, local = remote | complete in `main` via PR #141 | covered by `main` run | covered by `main` run | covered by `main` run | not run | BLOCKED | none (empty diff) | host prerequisites | already merged; no action |
| `fix/OB-queue-pause-resume` | `645147e8` | merged, 9 behind, **remote branch deleted** (local only) | complete in `main` via PR #140 | covered by `main` run | covered by `main` run | covered by `main` run | not run | BLOCKED | none (empty diff) | host prerequisites | already merged; no action |
| `docs/OB-gate-a-extension-audit` | `645147e8` | merged, 9 behind, **remote branch deleted** (local only) | complete in `main` via PR #140 | n/a (documentation) | n/a | n/a | n/a | n/a | none (empty diff) | none | already merged; no action |

"Local = remote" means `git rev-parse <branch>` equals `git rev-parse origin/<branch>`. Three branches no
longer exist on the remote (`git ls-remote --heads origin` returns nothing for them); their local refs remain
and point at commits already contained in `origin/main`. Repository instructions forbid deleting the local
branches, so they are left in place.

## 3. Why no branch is marked "ready to merge"

The matrix has no branch with unmerged work. Marking any of them "ready" would imply an merge WP-R01 must
perform, and none exists. The outstanding item is **verification evidence for the already-merged behaviour**,
which depends on the environment blockers in `RELEASE-BLOCKERS.md`, not on a branch decision.

## 4. Duplicate or conflicting fixes

| Area | Duplicate evidence | State |
| --- | --- | --- |
| Sandbox drive lifecycle | `fix/OB-sandbox-drive-lifecycle`, `fix/OB-gate2-ledger`, `fix/OB-cross-platform-runtime`, `fix/OB-p0-runtime-stabilization` all touch drive reclaim/lifecycle | all contained in `origin/main`; no conflicting tips |
| Script approval/cancellation | `fix/OB-script-approval-lifecycle`, `fix/OB-script-authorization`, `feature/OB-script-execute-hardening` | all contained in `origin/main` |
| Packaged/CLI discovery | `fix/OB-packaged-startup`, `fix/OB-service-registration-path`, `fix/OB-cli-startup-readiness` | all contained in `origin/main` |

No branch tip conflicts with another; the duplicates are historical and already reconciled.

## 5. Pull-request visibility

`gh` is not installed on this host (ENV-12), so open pull requests and Actions status could not be queried.
Branch comparison URL:
`https://github.com/b20vineeth/openBots/compare/main...fix/OB-repository-verification-stability`.
