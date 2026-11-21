# P0 consolidation — audit, root causes and verification

Status: **P0 blockers partially resolved; Gate B is not releasable.** Two P0 defects are fixed and
verified on Windows. One P0 defect has a confirmed root cause with an unfixed remainder. Phases D–E,
Desktop E2E and macOS verification were not performed.

This record supersedes the "stale launcher" explanation for the npm group in
[`RUNTIME-STABILIZATION-INVESTIGATION.md`](./RUNTIME-STABILIZATION-INVESTIGATION.md): the stale binary
was real, but it was not what made the npm integration test fail.

## 1. Repository audit

| Fact | Value |
| --- | --- |
| Worktree | `.worktrees/OB-p0-fix` (isolated from the primary checkout) |
| Branch | `fix/OB-p0-runtime-stabilization` |
| Base | `origin/main` at `8e43a10d` |
| Primary checkout | `fix/OB-project-folder-icons`, 22 commits behind `origin/main`, with untracked `doc/fix/security/46b1f620c424/` left untouched |
| Pull requests on `main` | #114 `51733042`, #115 `c30327ca`, #116 `cc5791d6`, #117 `8e43a10d`, #118 `4990fb66` — all merged |
| GitHub CLI | not installed on this host, so PR review was done from merged history |

A merged pull request is not acceptance. `packages/core/test/app.test.ts` on `origin/main` expects
`openbots/beta/1.2.3/sdk` while `packages/core/src/app.ts` on the same commit returns
`opencode/beta/1.2.3/sdk`. That test was failing on `main` when this work started, so the mandatory
checks did not run before those merges. CI cannot start jobs on this repository (billing), which is the
mechanical reason a red test could land.

## 2. Confirmed root causes

### 2.1 Application-owned identifiers still named OpenCode (P0, fixed)

`packages/core/src/app.ts` defaulted `name` to `opencode` and formatted the user agent as
`opencode/<channel>/<version>/<name>`. An unconfigured caller — the SDK, a test, any code path that did
not replace `App.Metadata` — therefore sent:

```
User-Agent: opencode/unknown/unknown/opencode
x-openbots-client: opencode
```

Fixed by making OpenBots the default identity and the user-agent namespace. The internal
`Context.Reference` tag is now `@openbots/App`.

### 2.2 The npm integration failure was a substituted-drive defect, not a timeout (P0, cause fixed for the failure mode, remainder open)

`builds and tests a real npm project and approves its exact commands` failed at its **first**
assertion, `output.status`, in 22.4 s — not at the approval-resource assertion the earlier record
suspected. Captured from the run (diagnostic logging, since removed):

```
checks[0].actual: "npm build, exit 1, 5636ms, failed_build"
checks[1].actual: "npm test, exit 1, 4462ms, failed_tests"
command: & 'C:\Users\...\openbots\runtimes\node\npm.cmd' 'run' 'build'
shell output: Cannot find drive. A drive with the name 'W' does not exist.
              DriveNotFoundException
```

The confined shell was started in a substituted drive root that did not exist. The host's drive table
showed why:

```
W:\: => C:\Users\Vineeth\AppData\Local\Temp\openbots-tool-dUUP2X   (directory gone)
X:\: => ...\openbots-tool-Xmc9G6                                    (directory gone)
Y:\: => ...\openbots-tool-dWJPlP                                    (directory gone)
Z:\: => ...\openbots-tool-mdb23u                                    (directory gone)
M:\:–V:\: => D:\                                                    (the user's own mappings)
```

`ShellSelect.ps` maps the working directory through `SandboxShell.mapWorkingDirectory`, which kept its
letter set in process memory only. `subst` mappings are host-wide, so every execution that did not
reach its `release()` (timeout, killed test, crashed host) left a letter pointing at a deleted
`openbots-tool-*` directory, and the next process could not tell a live mapping from a dead one.

Released by hand, the four dead mappings disappear and the test no longer fails with
`DriveNotFoundException` — it then stalls until the 240 s bound and leaks a fresh `Z:` instead. So
there are two defects:

1. **Drive lifecycle (fixed).** No ownership tracking, no reconciliation, no isolation from another
   owner's letters, and a `release()` that could remove a mapping the execution no longer owned.
2. **npm under a substituted root (open).** See §2.4.

### 2.4 npm still cannot start inside the container (P0, open)

Driving the failing case with the drive lifecycle fixed produced a clean, reproducible sequence, all
with the launcher rebuilt from current source and the drive table clean before each run.

| Shape | Result |
| --- | --- |
| PowerShell, substituted root, `npm.cmd run build` | 240 s stall, four drives leaked, no output |
| PowerShell, substituted root, `node npm-cli.js run build` (no batch shim) | 13.7 s, exit 1, `EPERM: lstat 'C:\'` in `realpathSync` → `toRealPath` → `Module._findPath` |
| the same with `--preserve-symlinks-main` | 11.3 s, `EPERM: lstat 'C:\'` from `Module._findPath` |
| the same with `--preserve-symlinks` | 10.4 s, the same `EPERM` |
| the same with both flags | 240 s stall, no output |
| `cmd.exe`, real (unsubstituted) working directory | 8.8 s, exit 1, `Access is denied.` |

Interpretation: Node resolves its module base through the working directory and canonicalizes it, and
the AppContainer cannot read metadata on `C:\` — so the base collapses to `C:\`, which is then
`lstat`ed and denied. `bun` never asks for that and works. `cmd.exe` cannot adopt the real directory at
all, so it is not an alternative shell. Node's own flags do not remove the base canonicalization, and
two of them reintroduce the stall.

This is the same wall the earlier investigation hit. Clearing it needs a decision below the build
tool: either the launcher grants a readable ancestor chain and the workspace can be reached without a
substitution, or the execution workspace is placed where its ancestors are readable by the container.
Neither is a `build_verify` change, and neither was implemented here.

### 2.3 A stale launcher verified as current (P0, fixed)

`<launcher>.manifest.json` recorded the binary's SHA-256 and `@openbots/core` version, but nothing tied
the artifact to the source it was built from. An old binary with its own old manifest therefore passed
verification in a worktree whose TypeScript had moved on. The manifest now also records a
`sourceDigest` (SHA-256 of `native/windows-sandbox/launcher.cs`), and the driver refuses the artifact
when the source beside the package disagrees, or when the digest is unrecorded. A packaged application
ships no source, so it compares nothing and claims nothing.

Current artifact:

```
sha256:       14afa4c20ce1d51b1c2cca860eccebc5ffd6f37d4c66d75ecd1e466a7f3d655b
sourceDigest: cb721b87c1be84d5e2df770b8dfb9080c77a7168c04a053776edb1644028371f
protocol:     2
```

## 3. Files changed

| File | Change |
| --- | --- |
| `packages/core/src/app.ts` | OpenBots default identity and user-agent namespace |
| `packages/core/src/shell/drive.ts` | **new** — ownership-tracked substituted-drive lifecycle |
| `packages/core/src/shell/sandbox.ts` | allocation through the lifecycle, `reconcile()` before first use, exhaustion reason |
| `packages/core/src/shell.ts` | refuses with `drive_pool_exhausted` and the remedy instead of running at an unusable path |
| `packages/core/src/filesystem/sandbox-manifest.ts` | records `sourceDigest` |
| `packages/core/src/filesystem/windows-driver.ts` | refuses `launcher_stale` / `launcher_source_unrecorded` |
| `packages/core/script/build-windows-sandbox.ts` | provisions the manifest with its source |
| `packages/core/test/app.test.ts` | default-identity regression |
| `packages/core/test/sandbox-drive.test.ts` | **new** — allocation, isolation, ownership, recovery, exhaustion |
| `packages/core/test/sandbox-lifecycle.test.ts` | stale-artifact regression |

No test expectation was weakened and no timeout was raised.

## 4. Exact verification (Windows, this host)

| Check | Command | Result |
| --- | --- | --- |
| Dependency install in the isolated worktree | `bun install` | **Pass** — 2163 packages, 75.85 s, exit 0 (the audit's `@sentry/server-utils` link failure did not reproduce) |
| Launcher rebuild | `bun run --cwd packages/core build:sandbox-launcher` | **Pass** — manifest with `sourceDigest` |
| Affected unit tests | `bun test test/app.test.ts test/sandbox-drive.test.ts test/sandbox-lifecycle.test.ts` | **Pass** — 18 pass, 0 fail, 61 assertions, 6.23 s |
| Package typecheck | `bun run typecheck` (`packages/core`) | **Pass** — 0 errors, 2110 files |
| npm production integration, single case | `bun test test/tool-build-integration.test.ts -t "builds and tests a real npm project"` | **Fail** — before the drive fix: `failed`, `DriveNotFoundException`, 22.4 s; after the drive fix: 240 s bound with four leaked drives, and every dispatch shape in §2.4 fails on the container's inability to canonicalize `C:\` |
| Nested bun project at a unicode path with spaces | same file, `-t "verifies a nested project at a path with spaces and unicode"` | **Pass** — 17.5 s, both commands exit 0, no drive leaked |
| Repository check | `bun run check` (worktree root) | **Pass** — 34/34 tasks successful, exit 0 |

## 5. Verification matrix

| Area | Windows | macOS |
| --- | --- | --- |
| Application identity / user agent | Implemented, tested, passed | Not tested |
| Drive ownership and reconvery | Implemented, tested, passed | Not applicable (POSIX has no `subst`) |
| Launcher provenance | Implemented, tested, passed | Not tested |
| npm execution through `build_verify` | Implemented, tested, **failed** (stall) | Not tested |
| Maven compilation and JUnit | Not tested — blocked on the machine-wide JDK | Not tested |
| Context compaction / branding in desktop | Not started | Not tested |
| Desktop E2E | **Blocked** — no model provider configured | Not tested |
| Script execution (Phase E) | Not started | Not tested |

macOS is not claimed anywhere. No macOS host was available.

## 6. Remaining blockers and approvals

1. **npm under a substituted root stalls** — the only remaining obstacle to the npm acceptance
   criterion. Needs work inside the npm dispatch shape, not a timeout change.
2. **Per-user JDK** — the machine-wide `JAVA_HOME` (`C:\Program Files\Microsoft\jdk-17.0.20.8-hotspot`)
   cannot be granted to an AppContainer. A per-user JDK 17+ install is required; **explicit approval is
   needed before downloading or installing one.** No machine-wide security policy was changed.
3. **CI** — GitHub Actions cannot start jobs (billing). Required status checks and branch protection
   therefore prove nothing, and this document does not change them. Recommended mandatory checks:
   `check` and `test` required for `main`, plus the npm and Python integration groups.
4. **Desktop E2E** — no provider configured.
5. **Phases D and E** (desktop compaction, token estimation, script execution) were not started; the
   release blockers in Phase A remain open, which the phase order requires.

## 7. Release readiness

**Not ready.** Two P0 defects are closed with evidence; one P0 (npm execution) has a confirmed cause
and an unfixed remainder, and the surrounding phases are untouched. Nothing was staged, committed,
pushed, merged or opened as a pull request.
