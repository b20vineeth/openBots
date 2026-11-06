# OB-40S-02: Node/npm, git init, and sandbox startup cost

Continuation of `ob40s/README.md`, on the same branch. Every number below is measured on the
validation host (Windows 11 x64, non-elevated, Bun 1.4.4, Node v24.14.1, npm 11.11.0,
Git 2.56.0.windows.2) through the real packaged launcher: version 0.7.0, protocol 2.

## 1. Startup cost: root cause and fix

Stage timings from the launcher's `OB40_TRACE` hook (wall-clock ms):

```
0 read-request | 84 request-read | 99 profile | 120 profile-create-hr=0 | 127 grant:<project> |
127 acl-write:<project> | 127 grant:<temp> | 127 grant:C:\WINDOWS\System32 |
127 grant:C:\Users\<user>\AppData\Local\Temp | 13875 grant-done | ... 13954 respond
```

Everything before the last ACL write finishes in **127 ms**; that one write takes **13.7 s**. Profile
creation is 24 ms and teardown 10 ms, so the AppContainer is not the cost. Two mechanisms explain it,
both confirmed with a standalone probe against `Directory.SetAccessControl`:

1. **Propagation.** A DACL write to a directory makes Windows re-propagate inherited entries over its
   subtree. `%LOCALAPPDATA%\Temp` has 705 children and took 9.0 s; an empty directory took 0 ms and a
   synthetic 400-file directory 48 ms. The launcher granted `traverse` on each root's parent — pure
   cost, because it wrote an ACL to `Temp` on every execution.
2. **Accumulation.** Every execution created a throwaway AppContainer SID, added an inheritable ACE
   for it, and never removed it. Each new run then re-propagated all of the dead entries as well, so
   the same trivial command degraded from 8.2 s to 13.9 s over a handful of runs.

Fixes, both in the launcher:

- **Ancestor grants removed.** An AppContainer token keeps `SeChangeNotifyPrivilege`, so traversal is
  not checked and the `traverse` ACE was never needed. Verified by running with the grant disabled:
  identical command, exit 0, output intact (the earlier suite passed too, 16/16).
- **Grants revoked after the child exits.** `Grant` now returns the paths it actually changed and
  `Revoke` removes the SID's `Modify`/`ReadAndExecute` entries before the profile is deleted. This
  preserves per-execution identity — the reason profiles are per execution at all — and stops the
  DACL from collecting one entry per run.

Measured effect, trivial `echo hi` under the sandbox:

| | before | after |
|---|---|---|
| single command | 8.2 s – 13.9 s | **0.20 s** |
| `windows-runtime` + `windows-driver` suites | ~167 s (with the request suite) | **4.73 s, 16 pass** |

The improvement is entirely removal of wasted ACL work; no grant the child needs was dropped, and no
isolation boundary was widened or narrowed.

## 2. Node and npm

### What was reproduced

`node --version` from the machine-wide install failed with
`GRANT_FAILED` on `C:\Program Files\nodejs` (see `ob40s/README.md`), because a standard user cannot
change that directory's DACL.

### What was implemented

- `Runtime.locate` now prefers per-user installs — OpenBots' own
  `%LOCALAPPDATA%\openbots\runtimes\<name>`, nvm, Volta, fnm, `%LOCALAPPDATA%\Programs\nodejs` —
  before `PATH` and before the machine-wide `C:\Program Files\nodejs` hint.
- `Runtime.grantable` classifies an install under `ProgramFiles`, `ProgramFiles(x86)`,
  `ProgramW6432` or `SystemRoot` as ungrantable.
- A command that **names** such a runtime is refused before spawn with
  `runtime_install_protected` and an actionable message naming the per-user directory to install into.
  An **implied** runtime (a project merely contains `node_modules`) is skipped instead, so an
  unrelated command is not refused.
- `select` now also splits on cmd's single `&` separator, so `mkdir .git & git init` names git.

Per-user Node support was verified with a real per-user installation (a portable copy under
`%LOCALAPPDATA%\openbots\runtimes\node`, no elevation, no ACL change anywhere machine-wide):

| case | result |
|---|---|
| `node --version` | **PASS** — `v24.14.1`, exit 0, 1.9 s |
| `node -e 1` | **PASS** — exit 0, 1.5 s |
| `node <script>` / `npm --version` / `npm test` / `npm run build` | **FAIL** — `EPERM lstat 'C:\'` |
| read-only write denial, cross-project read | unchanged (OS denial) |

### Why script execution still fails

Node's loader resolves the entry path through `realpathSync`, which stats the volume root:
`Error: EPERM: operation not permitted, lstat 'C:\'` from
`Module._findPath → toRealPath`. The container cannot read `C:\`: its DACL has seven entries, none of
which is `ALL APPLICATION PACKAGES` (only two capability SIDs). The same gap is visible directly —
`dir C:\` fails, `dir C:\Windows` reports access denied, while `type C:\Windows\win.ini` succeeds.
`node --version` and `node -e` avoid path resolution and therefore work.

## 3. git init

### What was reproduced

Inside an authorized project, `git init` creates `.git`, `.git/config` and `.git/refs`, then fails
with `error: cannot lock ref 'HEAD': unable to create directory for <project>/.git/HEAD`.
Everything git appears to need works from the same container: `mkdir .git`, `mkdir .git\refs`,
`echo > .git\HEAD`, `echo > .git\conf.txt` and `git status` all succeed, and `icacls` on the
container-created `.git` shows the inherited `Modify` ACE for the package SID.

### Root cause

`git init` creates `HEAD` through a lockfile, and the lockfile path goes through
`safe_create_leading_directories`, which walks every ancestor from the volume root. That walk stats
`C:\`, which the container cannot read, so the walk fails and git reports the leading directory it
was preparing as uncreatable. This is the same volume-root gap that breaks Node, not a grant
problem: repositories that already contain `HEAD` (created on the host) support `status`, `add`,
`commit`, `log` and `diff` without issue, and only the operation that must create it from scratch
fails.

### Status

Not fixed, and deliberately not worked around: pre-creating `.git`, running `git init` outside the
container, or granting an ancestor would each either mask the cause or widen access. It is blocked
on the same one-time provisioning step as Node.

## 4. Remaining blocker (single root cause)

The AppContainer cannot read the volume root's attributes. Both remaining failures follow from it,
and the minimal fix is a one-time, elevated, non-inheriting grant on the root only:

```
icacls C:\ /grant "*S-1-15-2-1:(RX)"
```

This was **not** performed: it is a machine-wide security change that needs an administrator and the
user's explicit approval, and the package forbids automatic system-directory ACL changes. Until it is
applied (or an equivalent provisioning step grants it), Node script execution, `npm`, and `git init`
stay blocked, and OB-40S is **not** complete.

## 5. Verification

| check | result |
|---|---|
| `bun test test/windows-runtime.test.ts test/windows-driver.test.ts` | 16 pass, 0 fail, 4.73 s |
| `bun run typecheck` (packages/core) | no type errors, 1,922 files |
| traverse-free execution | exit 0, output and file writes intact |
| grant revocation | per-execution SID removed from every granted path after the child exits |
| machine-wide refusal message | names the runtime and the per-user directory |

Security properties preserved: per-execution profile identity, project boundaries (no ancestor
grants), policy revision validation (`runtime_install_protected` is a pre-spawn refusal), Job Object
limits, cancellation and timeout paths, and fail-closed behaviour with no direct-spawn fallback.
