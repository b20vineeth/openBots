# Process lifecycle evidence — ownership, cancellation and reconciliation

Branch `fix/OB-sandbox-drive-lifecycle`, base `origin/main@81e6eff9`, worktree `.worktrees/OB-drive-lifecycle`.
Host: Windows 10.0.26300 x64, Bun 1.4.4, 16 GB RAM. Captured 2026-11-22.

This document records what the process lifecycle implementation does, and the commands that prove it. Every
number below comes from a command that was executed in this worktree; nothing is asserted from inspection alone.

## 1. Scope and existing infrastructure

| Area | Implementation | Status |
| --- | --- | --- |
| Process ownership registry | `packages/core/src/process/lifecycle.ts` (new) | Implemented |
| Profile reclamation and orphan services | `packages/desktop/e2e/support/profiles.ts` (new), `profiles.test.ts` | Implemented |
| Startup reconciliation | `packages/server/src/process.ts` (forced sweep at boot) | Implemented |
| Drive ledger attribution | `packages/core/src/shell/drive.ts` (`executionId`/`workspaceId`/`sessionId`) | Implemented |
| Shell child lifetime and cancellation | `packages/core/src/shell.ts`, `packages/core/src/shell/sandbox.ts` | Implemented |
| Launcher job termination | `packages/core/native/windows-sandbox` (unchanged by this work package) | Existing, re-verified |
| Security audit events | Existing execution and audit pipeline (unchanged) | Existing, re-verified |

No second registry, supervisor or credential store was added. The new module records ownership for processes the
application already starts; it does not replace the launcher's job object or the existing audit pipeline.

## 2. Ownership rules that prevent killing the wrong process

A process is terminated only when **all** of the following hold:

1. a record exists for it (service id, root, pid, OS start time, optional parent identity);
2. the pid is still alive and the OS reports the **same start time** (defeats pid reuse);
3. the reported **image path** lies inside the recorded root (defeats a same-named foreign program);
4. the recorded parent is gone, or its start time no longer matches (the launching instance ended).

Anything that cannot be proven is reported as `pid_reused`, `ownership_unverified` or `invalid_record` and is
**kept**. A sweep examines at most 128 records, and a corrupt registry loads as empty rather than authorising a
signal. These rules are exercised by `packages/core/test/process-lifecycle.test.ts` (8 cases) and by the profile
suite (10 cases), including the negative cases required by §6:

| Negative case | Guarantee |
| --- | --- |
| reused pid | a number reassigned to another process is never signalled |
| foreign image | a process running outside the recorded root is never signalled |
| live parent | a service owned by a running instance is preserved |
| name-only directory | a profile-shaped directory without ownership evidence is untouched |
| stale registration | a registered pid whose image is outside the profile is not signalled |

## 3. Executed evidence

| Command | Result | Duration | Evidence |
| --- | --- | --- | --- |
| `cd packages/core && bun test test/process-lifecycle.test.ts test/sandbox-drive.test.ts` | **39 pass, 0 fail**, 115 assertions | 3.5 s | `.audit-r02-drive.log` |
| `cd packages/core && bun test test/sandbox-drive-lifecycle.test.ts` | **11 pass, 0 fail**, 65 assertions | 31.4 s | `.audit-r02-lifecycle.log` |
| `cd packages/desktop && bun test e2e/support/profiles.test.ts` | **10 pass, 0 fail**, 26 assertions | 0.1 s | `.audit-r02-profiles.log` |
| `cd packages/core && bun test test/tool-shell.test.ts -t "early"` | **6 pass, 0 fail**, 15 assertions | 7.3 s | `.audit-r02-early.log` |
| `cd packages/core && bun test test/tool-shell.test.ts -t "keeps non-zero exits useful"` | **1 pass**, 4 assertions | 2.9 s | `.audit-r02-tool-shell.log` |
| `cd packages/core && bun test test/tool-shell.test.ts -t "junction"` | **1 pass**, 1 assertion | 2.3 s | `.audit-r02-junction.log` |

The lifecycle matrix runs real Windows processes through the real substitution table, not mocks. It covers normal
and failed release, cancellation by `SIGTERM`, timeout/`SIGKILL`, a deleted execution directory, a worker crash,
restart recovery of two mappings, two concurrent executions, 100 allocation/release cycles (21.6 s) and drive-letter
exhaustion.

## 4. Early exit and the original hang

`tool-shell.test.ts` previously timed out at 120 s per sandboxed case. The cause was not the sandbox: `ChangeSet.reconcile`
ran `git status` over the repository discovered by walking up from the scratch project, and a `.git` in the user's home
directory made each command scan the home tree. `Git.changes.status` now accepts a pathspec scope and `ChangeSet`
scopes to the project. The case that timed out in WP-R01 (`keeps non-zero exits useful`) now completes in **2.9 s**, and
the early-exit suite completes in **7.3 s**. No timeout was raised, no security control was disabled, and no assertion
was relaxed.

## 5. Shutdown, cancellation and shared services

- Cancellation terminates the whole job, not just the shell: the launcher's job object is closed, so children die with it
  (`enforces a timeout by terminating the job`, `cancels the complete job when the tool call is interrupted`).
- Drive release runs in an outer finalizer that is attached **before** the completion fiber can take ownership, so an
  execution that exits early still releases its letter (`early-exit` suite, 6 cases).
- An application instance that is still running keeps its own service: the parent identity check retains it
  (`preserves the service of an instance that is still running`).
- Startup reconciliation is forced once at boot and then throttled to one pass per 5 s on the request path, so a
  long-lived backend reclaims letters leaked after its first command without doing table work per request.

## 6. Resource verification at the end of this run

| Check | Result |
| --- | --- |
| OpenBots-owned drive mappings left behind | none — lifecycle matrix releases or reclaims every letter it creates; the 100-cycle run ends with an empty ledger |
| Stray launcher or CLI processes from these runs | none found by exact image query after the suites |
| Retention by design | no profile was live at capture; the sweep's 24 h age bound is unchanged |
| Ledger consistency | `[]` after the 100-cycle case and after the restart case |
