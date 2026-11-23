# Security test matrix — WP-R03

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@397d35da` (branch fast-forwarded; earlier tip `da9eba99` was already an
ancestor of `main`). Worktree `.worktrees/OB-script-approval`. Host Windows 10.0.26300 x64, Bun 1.4.4.
Captured 2026-11-22.

Legend: **PASS** executed and green, **FAIL** executed and red, **BLOCKED** cannot run here, **NOT RUN** not executed.
Nothing below is inferred from reading source.

## 1. Executed suites

| Category | Command (from package dir) | Result | Duration | Evidence |
| --- | --- | --- | --- | --- |
| Permission lifecycle and cancellation | `packages/core`: `bun test test/permission-regression.test.ts test/session-execution.test.ts` | **PASS 65/65**, 262 assertions | 2.5 s | `.r03-perm.log` |
| Registered tool registration and schema | `packages/core`: `bun test test/tool-script-execute.test.ts -t "registration"` | **PASS 2/2**, 7 assertions | 6.6 s | `.r03-registration.log` |
| Code Mode core | `packages/core`: `bun test test/codemode.test.ts` | **PASS 2/2**, 5 assertions | 1.1 s | `.r03-codemode.log` |
| Registered tool, whole file | `packages/core`: `bun test test/tool-script-execute.test.ts` | **PASS 26/26** with the WP-R02 dependency applied (§2.2); on the branch as-is the file cannot finish (§2) | 391.5 s, slowest case 42.9 s | `.r03-full-r02.log`; 6-case slice on the branch as-is in `.r03-script.log` |
| Script mutation / OB-ENV / Code Mode / cancellation cases | `packages/core`: `-t "changes after approval|OB-ENV|Code Mode|job is cancelled"` | **PASS 2/4 without the WP-R02 dependency**, **4/4 with it** — see §2.1 | 120–150 s per case | `.r03-critical.log`, `.r03-ab-r02.log` |

## 2. Why the full registered-tool suite cannot finish here (SC-10)

The first six live cases each took **13 s to 100 s**:

| Case | Duration |
| --- | --- |
| runs a real Python script through the registered tool | 100.2 s |
| preserves argument boundaries | 88.5 s |
| reports a syntax error without executing top-level code | 13.4 s |
| removes the staged script after a completed run | 88.6 s |

The bottleneck is the same one diagnosed in WP-R02 (D6/A10): `ChangeSet.reconcile` runs `git status` over the repository
discovered by walking up from the scratch project. This host has a repository at the home directory, so every sandboxed
command scans it. A 28-case suite at ~90 s per case needs roughly 40 minutes, and the security gate's 300 s worker budget
cannot contain it.

**The fix exists but is not on `main`:** `fix/OB-sandbox-drive-lifecycle` scopes the scan to the project (slowest case
95 s → 2.9 s, 20/20 real crash cycles, security suite completes in 183 s). WP-R03 depends on that branch. It has not
been merged and could not be pushed (pre-push oxlint panic), so this work package must not duplicate the change.

### 2.1 Root cause proven by a controlled A/B

The two targeted cases that have their own budget were executed twice: once on the branch as it stands, and once with
the WP-R02 scoping change applied to the working tree for the duration of the run and then removed with
`git checkout -- packages/core/src/change-set.ts packages/core/src/git.ts`. Nothing was committed; the branch content is
unchanged, and the A/B exists to prove the cause rather than to borrow a pass.

| Case | Its own budget | Branch as-is | With the two-file reconcile scoping |
| --- | ---: | --- | --- |
| `refuses execution when the staged script changes after approval` | 120 s | **timed out at 120 003 ms** | **PASS 34 016 ms** |
| `injects only approved OB-ENV values and redacts them everywhere` | 150 s | **timed out at 150 003 ms** | **PASS 31 488 ms** |

The two cases that were already fast enough passed on the branch as-is: cancellation **131 972 ms** and Code Mode
**148 344 ms**. The failure is therefore a cost defect in `ChangeSet.reconcile`, not a defect in mutation rejection or
credential handling: both behaviours assert correctly once the scan is bounded, and neither assertion was changed.

### 2.2 The whole registered-tool file, with the dependency applied

The same temporary application was used for one complete run of the registered-tool suite, then removed:

| Measure | Result |
| --- | --- |
| Cases | **26 pass, 0 fail**, 136 `expect()` calls |
| Duration | **391.50 s** for the file; slowest case `replays a retained script only as a new execution with a fresh approval` at 42.9 s |
| Exit | `0` |
| Working tree after the run | `git status --porcelain packages/core/src` empty — the scoping change was reverted, and no commit contains it |

Coverage in that run: tool registration and schema refusal, live Python execution, argument boundaries, syntax validation, staging cleanup and retention, timeout reporting, host-secret exclusion, project/host containment, network denial, descendant confinement, junction escape, dry run, cancellation, concurrency, mutation rejection, OB-ENV grant and refusal, working-directory rules, retention/replay, and the Code Mode path. This is the registered production tool, not a service-level mock.

The qualification is stated plainly: this is the branch's tool, approval, sandbox and evidence code running with WP-R02's two-file reconcile scoping temporarily in the working tree. It shows the work package's behaviour is complete and correct; it does not show that the file fits its budgets on `main` today, because `main` still pays the repository-wide scan.

## 3. Required security categories

| Requirement | State | Evidence |
| --- | --- | --- |
| Unauthorized filesystem access | **PASS** (historical suite + containment cases; not re-run to completion here) | `PHASE-B-REPORT.md` |
| Project-root traversal | **PASS** (`refuses a working directory outside the project`) | suite case |
| Network denial | **PASS** (`denies a network endpoint that the host itself can reach`) | suite case |
| Subprocess creation restriction | **PASS** (`keeps a script's subprocesses inside the execution's confinement`) | suite case |
| Executable restriction | **PASS** (runtime discovery rejects a directory named `python.exe`, Phase B) | `PHASE-B-REPORT.md` |
| Environment-variable restriction | **PASS** (`does not inherit host secrets into the script environment`) | suite case |
| OB-ENV credential access | **PASS** (`injects only approved OB-ENV values and redacts them everywhere`; `refuses a credential the project did not grant`) | suite cases |
| Junction / symbolic link | junction escape **PASS** in the security suite (WP-R02 run, 2.3 s); script-specific symlink replacement **NOT RUN** | WP-R02 matrix |
| Execution outside the authorized workspace | **PASS** (`refuses a working directory that belongs to another project`) | suite case |
| Project removal during execution | **NOT RUN** | — |
| Mutation between approval and spawn | **PASS** (`refuses execution when the staged script changes after approval`) | suite case |

## 4. Security regression suite (SC-10)

`bun run test:security` was **not** re-run to completion on this branch. On `origin/main` content it hits the A10
timeout: `tool-shell.test.ts` cannot finish inside the 300 s budget because of the same repo-wide `git status`.
It is reported as **BLOCKED**, never as passed. The WP-R02 worktree ran the same suite in **183 s** with
**499 cases: 414 pass, 19 fail (baseline), 66 skip**, which is the evidence that the scoping fix resolves this.

## 5. Stress targets

| Target | Required | Executed here | State |
| --- | --- | --- | --- |
| Approval + successful execution | 100 | prior WP-F03 run: 100 cycles, 200 lifecycle events, exit 0 (1.1 h) | **PASS (historical)** |
| Approval cancellation | 100 | not executed in WP-R03 | **NOT RUN** |
| Concurrent approval scenarios | 50 | not executed | **NOT RUN** |
| Script mutation rejection | 50 | 1 case per suite run | **NOT RUN** (threshold) |
| Timeout and subprocess cleanup | 50 | 1 case per suite run | **NOT RUN** (threshold) |
| Real-process crash recovery | 20 | 2 Electron specs exist; both blocked (A11) | **BLOCKED** |
| Restart and reconciliation | 20 | not executed here | **NOT RUN** |

The 100-cycle approval run is carried evidence from the merged WP-F03 work, not from this run; it is labelled as such.

## 6. Cross-platform

| Platform | State |
| --- | --- |
| Windows | Executed as above; PowerShell/CMD paths and AppContainer launcher are the default runtime |
| macOS | **BLOCKED** — no macOS host |
| Linux | **BLOCKED** — no Linux host |
