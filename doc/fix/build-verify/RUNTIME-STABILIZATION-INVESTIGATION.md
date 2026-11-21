# Runtime stabilization — investigation record

Status: **investigation complete for the npm report; stabilization work not started.** Branch
`fix/OB-runtime-stabilization`, based on `origin/main` at `c30327ca`. No production code was changed.

## What was claimed and what turned out to be true

The merged Gate B record says five npm production integration tests fail by reaching a 240 s bound. That
was measured on the `OB-build-exec` worktree. Re-measured here, on a clean checkout with a launcher
rebuilt from current source and dependencies installed, the npm group reports **6 pass / 1 fail**, each
case completing in 4–8 s.

The 240 s stall was therefore a **stale local launcher binary**, not a defect merged in PR #114. The
packaged `native/windows-sandbox/bin/openbots-sandbox.exe` is a build artifact that is not tracked, so an
old worktree keeps running an old launcher while the TypeScript around it moves on.

## Evidence

Launcher harness (`script/windows-npm-acceptance.ps1`) against the same per-user Node installation:

| Case | Exit | Time | Output |
|---|---|---|---|
| `cmd /c "npm --version"` | 0 | 4.0 s | 11.11.0 |
| `cmd /c "npm run hello"` | 0 | 2.4 s | `SCRIPT_OK` |
| `cmd /c node …\npm-cli.js --version` | 0 | 1.9 s | 11.11.0 |

Production suite, npm group, this branch:

| Test | Result |
|---|---|
| `nested workspaces > selects one npm package of a monorepo by its directory` | pass, 8.3 s |
| `npm projects > reports an npm compilation failure with its exit code` | pass, 5.0 s |
| `npm projects > reports an npm test failure as a test failure` | pass, 5.0 s |
| `npm projects > reports a missing dependency instead of a pass` | pass, 5.0 s |
| `npm projects > does not invent commands when the manifest declares no scripts` | pass, 3.4 s |
| `npm projects > times out an npm build that does not finish` | pass, 4.3 s |
| `npm projects > builds and tests a real npm project and approves its exact commands` | **fail, 7.5 s** |

## Why the dispatch path differs from the harness

`cmd.exe` follows the process working directory and keeps the authorized path, which is why the harness
never exercises the mapping path. PowerShell cannot adopt a working directory whose ancestors are outside
the grant, so `ShellSelect.ps` triggers `SandboxShell.mapWorkingDirectory` and the child starts at a
substituted root (`Z:\`) while the grants stay on the real paths.

The drive pool is healthy on this machine: `M:`–`V:` are permanently mapped by something else, and `Z:`,
`Y:`, `X:`, `W:` are free, so an exhausted pool is ruled out as the cause here. It remains a real risk
(see below), because a killed run leaks its mapping.

## Still open

1. **One npm assertion.** `builds and tests a real npm project and approves its exact commands` fails in
   7.5 s rather than timing out; the candidate is the assertion on the approval resources of the planned
   command shape. Characterising it is the next task.
2. **Sandbox resource lifecycle.** No ownership tracking, timeout/cancel/unexpected-termination cleanup,
   startup reconciliation, pool-exhaustion handling or concurrent-session isolation exists. Leaked
   `subst` mappings have been observed after interrupted runs, pointing at abandoned
   `%TEMP%\openbots-tool-*` trees.
3. **Maven.** Blocked on a machine-wide `JAVA_HOME`; a per-user JDK is required and needs explicit
   approval before download.
4. **Desktop E2E.** No model provider configured.
5. **Regression and CI.** The earlier full-suite numbers (28 pass / 5 fail, 564 pass / 5 fail) came from
   the stale-launcher worktree and are superseded; they must be re-measured here before any release
   decision. GitHub Actions cannot start jobs because of billing restrictions, so CI remains an
   unverified gate, and branch protection cannot be validated from here.

## Consequence for process

Because the launcher is an untracked artifact, a worktree can silently run a launcher older than its
source. Any verification run must rebuild the launcher first (`bun run --cwd packages/core
build:sandbox-launcher`), and the reports should say which launcher revision produced the numbers.
