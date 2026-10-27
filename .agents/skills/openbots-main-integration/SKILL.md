---
name: openbots-main-integration
description: Mandatory safe Git integration and validation skill for OpenBots. Use whenever completing a development work package, finishing a feature implementation, merging a branch, preparing a release, pushing code to GitHub, reviewing pending Git changes, or verifying that work is incorporated into main. Enforces zero data loss, strict pre-merge audit, verification gates, fast-forward/merge discipline, and explicit confirmation protocols.
---

# OpenBots Main Integration & Git Delivery Skill

The `openbots-main-integration` skill defines the mandatory Git workflow, safety gates, and integration procedures for all development activities in OpenBots repositories.

Every completed feature, bugfix, refactor, or configuration change must be safely reviewed, validated, and integrated into the `main` branch before being considered done.

---

## 1. Core Principles & Git Policy

1. **`main` is the Single Integration Branch:**
   - All feature and task branches must ultimately integrate into `main`.
   - Never leave completed features isolated on stale development branches.
2. **Absolute Non-Destructive Invariance:**
   - Never overwrite or revert existing `main` changes to force an integration.
   - Never delete unmerged commits or branches.
   - Never silently discard working-tree modifications or stashes.
   - Never bypass Husky, Git hooks, or verification gates (`--no-verify` is strictly prohibited).
   - Never force-push (`git push --force` or `--force-with-lease` are prohibited).
   - Never rewrite shared branch history.
3. **Explicit Approval Gate:**
   - Any state change to `main` (merging, rebasing, committing) or remote publication (`git push`) requires explicit user confirmation.

---

## 2. Skill Activation Triggers

Codex / AI assistants must activate this skill whenever requested to:
- Complete or wrap up a development work package or task.
- Finish a feature implementation or bug fix.
- Merge a branch into `main`.
- Prepare a release or deployment tag.
- Push code to GitHub or any upstream remote.
- Review pending Git changes, unmerged branches, or unpushed commits.
- Verify whether work is incorporated into `main`.

At the conclusion of each development task, provide the **Integration Completion Report** (§8).

---

## 3. Pre-Merge Safety Audit (Read-Only)

Before any merge or branch operation, execute a safe read-only audit. **Do not modify the repository during this stage.**

### Step 3.1: Inspect Working Tree & Current State
```bash
git status --short --branch
git status
```
- Verify whether the working tree is clean.
- Identify all modified, staged, unstaged, and untracked files.
- If uncommitted changes exist, stop and report them. Never stash or discard automatically.

### Step 3.2: Record Base SHAs & History
```bash
git rev-parse HEAD
git rev-parse main
git log -n 5 --oneline --decorate main
```
- Record the exact SHA of current `main`.

### Step 3.3: Fetch Remote References Safely
```bash
git fetch origin
```
- **Do not** use `--prune` if remote-tracking references should be preserved.
- Compare local `main` with remote `origin/main`:
```bash
git log --oneline main..origin/main
git log --oneline origin/main..main
git diff --stat main origin/main
```

### Step 3.4: Compare Target & Feature Branches
For each candidate branch `<feature-branch>`:
```bash
# Check if feature-branch is already an ancestor of main (already merged)
git merge-base --is-ancestor <feature-branch> main

# Check commits on feature branch not in main
git log --oneline main..<feature-branch>

# Check commits on main not in feature branch
git log --oneline <feature-branch>..main

# Inspect file diff summary
git diff --stat main...<feature-branch>
```

### Step 3.5: Conflict Pre-Detection
- Check for overlapping file modifications between `main..<feature-branch>` and `origin/main..main`.
- Verify whether any squashed, rebased, or cherry-picked equivalents already exist in `main`.

---

## 4. Mandatory Verification Gates

Before integrating any work into `main`, run all applicable verification checks. **Do not integrate if any check fails.**

### Required Checks Matrix

1. **Lint & Code Integrity:**
   ```bash
   bun run check
   ```
2. **Typecheck:**
   - From affected package directories (e.g., `packages/core`, `packages/app`):
   ```bash
   bun run typecheck
   ```
   - For official declaration-emit validation when relevant:
   ```bash
   bun run typecheck:tsc
   ```
3. **Automated Unit & Integration Tests:**
   - From affected package directories (e.g., `packages/core`):
   ```bash
   bun test
   ```
   - Or test specific affected test files.
4. **Security & Endpoint Isolation:**
   - Confirm fail-closed network policies and credential isolation remain intact.
5. **Desktop & Application Build Verification:**
   - For desktop/shell changes:
   ```bash
   bun run build
   ```

*Strict Rule: Never remove tests, delete test files, weaken security rules, or add `@ts-ignore` to bypass a failing check.*

---

## 5. Safe Integration Procedure

When all verification gates pass and the audit confirms clean eligibility:

### Step 5.1: Plan & Present Integration Strategy
Determine the merge path:
- **Fast-Forward:** Feature branch is directly ahead of `main` with no divergent commits on `main`.
- **Merge Commit (Non-Fast-Forward):** Independent branch history that preserves context (`git merge --no-ff <feature-branch>`).

### Step 5.2: Solicit Explicit Approval
Present the audit summary, the files changed, the commit count, and the exact Git commands to be executed. **Wait for explicit user approval before running any merge.**

### Step 5.3: Execute Integration on `main`
Once approved:
1. Ensure working tree is clean.
2. Checkout or target `main`:
   ```bash
   git checkout main
   ```
3. Apply merge:
   ```bash
   git merge --no-ff <feature-branch> -m "feat(scope): integrate <feature-branch> into main"
   ```
   *(Or fast-forward if approved: `git merge --ff-only <feature-branch>`)*
4. Verify ancestry:
   ```bash
   git merge-base --is-ancestor <feature-branch> main
   ```

### Step 5.4: Post-Merge Verification
1. Run `bun run check` and package test suites on the merged tree.
2. Confirm all historical `main` commits are intact.
3. If conflicts occur during merge:
   - **Immediately stop.**
   - Do not automatically choose `--ours` or `--theirs` across entire files.
   - Document the conflicting symbols or files clearly for interactive resolution.

---

## 6. Remote Publication (Push) Policy

1. Compare local `main` with `origin/main`:
   ```bash
   git log --oneline origin/main..main
   ```
2. Confirm the exact commit list to be published.
3. Request explicit user confirmation to push.
4. Push using standard, safe parameters:
   ```bash
   git push origin main
   ```
5. Verify remote status post-push:
   ```bash
   git status --short --branch
   git rev-parse HEAD
   git rev-parse origin/main
   ```

---

## 7. Strictly Forbidden Commands

The following commands are strictly prohibited in any script, automation, or interactive step:

| Forbidden Command | Risk / Failure Mode | Allowed Safe Alternative |
|---|---|---|
| `git reset --hard` | Destroys uncommitted and committed work | Inspect with `git diff` or use `git stash create` |
| `git clean -fd` | Deletes untracked user files permanently | Inspect untracked files with `git status` |
| `git push --force` / `--force-with-lease` | Overwrites upstream remote history | Normal non-force `git push` |
| `git branch -D` | Destroys branch pointer and orphan commits | Retain branch or use safe `git branch -d` only after verification |
| `git checkout -- <file>` / `git restore` | Discards unstaged modifications | Review differences with `git diff` |
| `git push --no-verify` | Bypasses pre-push safety hooks | Fix underlying test/lint errors |
| Auto-accepting conflict sides | Causes silent code deletion/regression | Interactive 3-way conflict analysis |

---

## 8. Integration Completion Report Format

Every development or integration task must conclude with the following standardized report:

```markdown
### OpenBots Integration Completion Report

| Field | Result |
|---|---|
| **Feature / Work Package** | `<Name of feature / task>` |
| **Working Branch** | `<branch-name>` |
| **Latest Commit SHA** | `<commit-sha>` |
| **Validation Gates** | `Pass` / `Fail` (Lint: Pass, Typecheck: Pass, Tests: Pass) |
| **Local `main` Integration** | `Merged` / `Pending` / `Blocked` |
| **Remote `origin/main` Publication** | `Pushed` / `Pending Approval` / `Blocked` |
| **Pending Commits** | `<count>` commits ahead of origin/main |
| **Conflicts** | `None` / `<details>` |
| **Data-Loss Risk** | `None identified` / `Review required` |

**Verification Details:**
- Pre-merge main SHA: `<sha>`
- Post-merge main SHA: `<sha>`
- Validation commands executed: `<commands>`
- Operations withheld awaiting approval: `<list>`
```
