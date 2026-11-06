# OB-40 Pre-T-07A: AppContainer ancestor access design

Status: **design and isolated prototype complete; no production ACL changed.**
Approval is required before any ancestor or volume-root ACE is applied to a real machine.

## Problem

Three failures share one cause: an AppContainer holds an ACE on the authorized directory and the
approved runtime directories, but none on the directories above them.

| Failure | Observed | Where |
|---|---|---|
| npm | `EPERM: operation not permitted, lstat 'C:\'`, exit 1 | `node:fs` `realpathSync` while resolving the npm entry point |
| PowerShell | `Set-Location` raises `UnauthorizedAccessException`; provider location falls back to `C:\`; relative paths resolve there | PowerShell file-system provider |
| ShellTool | `reports the shell ID for a running command` hangs until its 15 s deadline because the release file is polled by a relative path | follows from the PowerShell defect |

The launcher deliberately does not grant ancestors: an AppContainer token keeps
`SeChangeNotifyPrivilege`, so ordinary opens do not need traversal, and a DACL write on an ancestor
such as `%LOCALAPPDATA%\Temp` makes Windows re-propagate inherited entries over that whole subtree.

## Measured Windows access semantics

Prototype: a disposable volume root created with `subst` over a directory the probe owns, so the
measured rights are real NTFS/AppContainer semantics while no production ACL is touched. The
AppContainer SID is the one the launcher derives for the execution
(`OpenBots.Job.` + the first 10 bytes of `SHA256(projectId + ":" + executionId)`), granted with
`InheritanceFlags.None` and `PropagationFlags.None`.

Ancestors carried the same ACE; the project itself was granted read/write by the launcher.

| Rights on ancestors | `lstat`/attributes of ancestor | listing of ancestor | sibling read | sibling list | parent read | sibling write | junction escape | `Set-Location` | relative | absolute |
|---|---|---|---|---|---|---|---|---|---|---|
| none | denied | denied | denied | denied | denied | denied | denied | denied (`UnauthorizedAccessException`) | False | True |
| `Traverse` | denied | denied | denied | denied | denied | denied | denied | denied (`DriveNotFoundException`) | False | **False** |
| `Traverse, ReadAttributes` | **allowed** | denied | denied | denied | denied | denied | denied | **ok** | **True** | **True** |
| `ReadAndExecute` | allowed | **allowed** | denied | denied | denied | denied | denied | ok | True | True |

Findings:

1. The minimum rights set that restores PowerShell's working directory is
   `FILE_TRAVERSE | FILE_READ_ATTRIBUTES`, non-inheriting. It is exactly what path resolution needs
   and nothing more.
2. `Traverse` alone is **strictly worse than nothing**: it turns a working absolute read into
   `DriveNotFoundException` and a failing absolute path.
3. A `ReadAndExecute` (or `(OI)(CI)RX`) grant on an ancestor is over-broad: it permits enumeration of
   that ancestor, disclosing the names of siblings whose content stays unreadable. Metadata rights and
   listing rights must be separated.
4. Sibling content, parent files, writes and a junction pointing out of the project stayed denied at
   every rights level, including `ReadAndExecute`, because the sibling has no ACE of its own and ACLs
   apply through reparse points.
5. Nothing here widens access to *content*: the leak introduced by a broad ancestor grant is name
   disclosure of the ancestor's own children.

## npm: the volume root, not the project ancestors

npm is not blocked by the project's ancestors. Node resolves its own entry point and walks that
path's ancestors to the root of the volume that holds the runtime, which for a machine-wide or
per-user runtime is `C:\`. No grant on the project's own ancestor chain affects that walk.

Measured with the real launcher and the real npm installation:

| Runtime placement | Result |
|---|---|
| Runtime on `C:` (production layout) | exit 1, `EPERM lstat 'C:\'` |
| Runtime staged on a sandbox-owned volume root (`subst`) | exit 0, `11.11.0` |

Because the launcher already grants the executable's own directory with inherited read/execute, a
runtime executed through a root the container owns needs **no ancestor or volume-root ACE at all**.

## Alternatives

| Option | Security | Compatibility | Complexity | Performance | Reversibility |
|---|---|---|---|---|---|
| **A. Narrow ancestor access** (`Traverse, ReadAttributes`, non-inheriting, per-SID) | Minimal rights, no listing, no content access; but writes a shared, machine-wide DACL (for real projects: `C:\`, `C:\Users\...`) | Fixes PowerShell location; does not fix npm | Medium: needs ancestor-chain enumeration, reparse rejection, ACL bookkeeping, crash recovery | Ancestor DACL writes can trigger inheritance re-propagation over large subtrees | Poor: machine-wide ACEs, needs reliable rollback |
| **B. Sandbox-local runtime staging** (runtime executed through a sandbox-owned volume root) | No ACL change; the runtime tree is read/execute-only for the sandbox | **Fixes npm** (verified); unchanged for node, bun, git, cmd | Low-medium: mapping lifecycle, drive-letter allocation, cleanup | Mapping overhead is a few ms; no ACL propagation | Good: mapping disappears with the execution |
| **C. Virtualized project-root mapping** (`subst` over the cwd) | No ACL change; grants nothing new | **Fixes PowerShell** (shipped, `e775e431`) | Low | ~10–20 ms per execution | Good: removed when the execution settles |
| **D. Runtime-specific compatibility layer** (fork/patch node's `realpath` or npm's bootstrap) | No ACL change | Fixes npm only | High long-term: forks of runtime bootstrap code | Neutral | Poor: permanent maintenance of a fork |

Option D is rejected: it means maintaining a patched module-resolution/bootstrap path against every
Node and npm release, with no upstream guarantee.

## Recommended design

1. **PowerShell working directory: Option C** — already implemented (`e775e431`): the authorized
   working directory is exposed through a per-execution mapped root, released when the run settles.
   No ACL is touched.
2. **npm and other runtime bootstraps: Option B** — execute approved runtimes through a
   sandbox-owned root so the realpath walk terminates at a root the container already owns. Measured
   `11.11.0`, exit 0, no ACL change. This belongs in runtime provisioning (Pre-T-07 §6), not in an
   ACL change.
3. **Option A is not recommended and not implemented.** It is documented here as the only fallback if
   a runtime genuinely cannot be staged, and it requires explicit approval because it writes ACEs on
   shared, machine-wide directories.

## Requirements mapping

| Requirement | Status |
|---|---|
| 1. Only documented minimum rights | `Traverse` + `ReadAttributes` measured; nothing broader proposed |
| 2. No inherited access | ACEs use `InheritanceFlags.None`; children gained nothing in the matrix |
| 3. No broad volume permissions | Option A is not recommended; Option B/C touch no ACL |
| 4. No sibling content access | Verified denied at every rights level |
| 5. No unrelated ACL edits | Prototype only touches directories it created |
| 6. Every ACL change tracked | Grant returns the resulting SDDL per path |
| 7. Reliable rollback | Revoke restores the exact original SDDL (asserted) |
| 8. Reject unsupported layouts | `canonical()` already rejects reparse points on runtime paths |
| 9. Reject unsafe reparse paths | Junction escape denied under all configurations |
| 10. Fail closed | A refused grant fails the execution; no unrestricted fallback exists |

## Prototype

`packages/core/test/sandbox-ancestor-access.test.ts` with
`packages/core/test/fixtures/ancestor-access.ps1`. Opt in from `packages/core`:

```
OB40_ANCESTOR_PROBE=1 bun test test/sandbox-ancestor-access.test.ts
```

It derives the launcher's AppContainer SID, builds a disposable `subst` volume with a project, a
sibling, a parent file and a junction out of the project, applies and removes ancestor ACEs, and runs
the real launcher for every assertion. It asserts the security properties above, the exact rollback of
every security descriptor, and that the staged-runtime npm start succeeds while the unstaged one
fails.

## Risks and approval gate

- Any ancestor ACE for a real project lands on `C:\` and user-profile directories: machine-wide,
  shared with every other process, and expensive to re-propagate.
- Concurrency and crash recovery for shared ancestor ACEs are unproven; Option A would need a
  reference-counted, crash-recoverable grant manager before production use.
- Option B and C introduce session-scoped drive mappings: they must be allocated without collision
  and removed on completion, cancellation and failure. Crash leaves a stale mapping until logoff.
- Mapped roots change the shell's own view of its working directory (`$PWD` reports the mapped root)
  while `Shell.info.cwd` keeps the authorized path.

**Approval required:** applying any ancestor or volume-root ACE to a production machine.

## Recommendation

**GO** for Option C (shipped) and Option B (runtime staging) — no ACL change, measured, reversible.
**NO-GO** for production ancestor or volume-root ACL changes (Option A) until a reference-counted,
crash-recoverable grant manager and its concurrency behaviour are designed and reviewed.
