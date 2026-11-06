# OB-40S-03: Windows runtime compatibility and cross-platform runtime interfaces

Status: **PARTIAL / BLOCKED**. The cross-platform runtime interfaces and the least-privilege
provisioning procedure are implemented and tested. Node scripts, npm and `git init` remain blocked
because the only fix is a machine-wide grant that this package is not allowed to apply
automatically and that was not applied during validation. Nothing was merged.

Branch: `feature/OB-40S-03-runtime-compatibility`, cut from `origin/main` = `5a8bdd20`.

## 1. Git baseline

| Check | Result |
|---|---|
| Branch at start | `main` |
| `main` / `origin/main` | `5a8bdd20a506e7e78ad26fca106aeb99e07cebd0` (fetched and compared, identical) |
| Reported baseline verified | Yes — `main` is the merge that contains PR #3 (OB-40S); 29/29 sandbox tests reproduce |
| OB-40 branches | `feature/OB-40-agent-security-sandbox` (`4275da51`), `feature/OB-40P-default-sandbox-enforcement` (`ea45d436`), `feature/OB-40Q-cross-platform-sandbox` (`67cd1cb8`), `feature/OB-40S-windows-runtime-compatibility` (`fd11d39e`), `OB-40R-macos-feasibility` (`7aa3e634`) — all already merged into `main` |
| Untracked OB-40Q planning documents | `docs/security/ob40q/07-roadmap-update.md`, `docs/security/ob40q/macos-feasibility.md` — preserved, untouched, not committed |
| Reset / clean / rebase | none performed |

## 2. Root-cause analysis

Reproduced through the packaged launcher (v0.7.0, protocol 2, manifest sha256 `a4ab0f20…`) with a
**grantable portable Node** — `node.exe`, `npm`, `npx` and `node_modules` copied into a user-owned
temp directory and passed as `pathDirectories`. No install, no elevation, no machine-wide change.

| Command | Exit | Exact failure |
|---|---|---|
| `node --version` | 0 | `v24.14.1` |
| `node script.js` | 1 | `Error: EPERM: operation not permitted, lstat 'C:\'` — `errno -4048`, `code EPERM`, `syscall lstat` at `Object.realpathSync (node:fs:2733)` → `toRealPath (node:internal/modules/helpers:62)` → `Module._findPath (loader:781)` → `resolveMainPath` |
| `npm --version` | 1 | same `EPERM … lstat 'C:\'` (npm.cmd starts node) |
| `npm run build` | 1 | same |
| `npm test` | 1 | same |
| `git init` | 1 | `error: cannot lock ref 'HEAD': unable to create directory for …/proj/.git/HEAD` (`.git/config`, `.git/refs` created first) |
| `git init --separate-git-dir=%TEMP%\gd` | 128 | `fatal: Invalid path 'C:/Users': Permission denied` |
| `git status` (parent not granted) | 128 | `fatal: failed to stat '<parent>': Permission denied` |
| `dir C:` | 1 | `Access is denied.` |
| `type %SystemRoot%\win.ini` | 0 | file content — file reads inside System32 are fine |
| `powershell $PSVersionTable` | 0 | `5` |
| `python --version` | 1 | `'python' is not recognized …` (not in the allowlist) |

### Cause, isolated

| Candidate | Verdict |
|---|---|
| File read permissions | **Rejected** — `type` of a System32 file succeeds; project reads/writes succeed |
| Executable dependencies / DLL loading | **Rejected** — `node --version` and PowerShell 5.1 start and run inside the container |
| Runtime path resolution (PATH) | **Rejected** — the portable runtime is granted and found; `node --version` proves it |
| Git internal directory creation | **Contributing, not causal** — git creates `.git/config` and `.git/refs` then fails creating `HEAD`, and `--separate-git-dir` fails earlier on a parent path |
| ACL inheritance | **Contributing** — inherited `Modify` on the project works; the failure is above the root |
| **Volume-root traversal / directory metadata** | **CAUSE.** Node calls `realpathSync`, which walks from the volume root and **lstats `C:\`**; git's leading-directory walk does the same. An AppContainer token has no ACE on the volume root object, so the metadata query returns `EPERM`/denied |

Host evidence:

```
icacls C:\  →  S-1-15-3-600613-1-1-…:(RX)
               BUILTIN\Administrators:(OI)(CI)(F)
               NT AUTHORITY\SYSTEM:(OI)(CI)(F)
               BUILTIN\Users:(OI)(CI)(RX)
               NT AUTHORITY\Authenticated Users:(OI)(CI)(IO)(M)
               S-1-15-3-65536-…:(S,RD,X,RA)
               Mandatory Label\High Mandatory Level:(OI)(NP)(IO)(NW)
```

No `ALL APPLICATION PACKAGES` (S-1-15-2-1) entry, and an AppContainer token's user groups are
deny-only, so `BUILTIN\Users` does not apply. The two `S-1-15-3` entries are *capability* SIDs placed
by unrelated software — they demonstrate both the mechanism and that other vendors already solved
this the same way.

**A second, distinct defect:** git also stats the project's **parent**, so a project nested inside an
ungranted directory fails even when `.git` already exists (`git status` case above). This is not
volume-root-specific and is not fixed by any volume grant.

## 3. Security decision gate

| | A. Minimal AppContainer volume-root permission | B. Per-user / portable runtimes | C. Installer-managed provisioning with approval | D. Runtime packaging that avoids protected paths |
|---|---|---|---|---|
| Mechanism | `S-1-15-2-1` (or a dedicated capability SID) granted `ReadAttributes+Synchronize` on the volume root, non-inheriting | Runtimes discovered under `%LOCALAPPDATA%`, `~/.bun`, nvm/volta/fnm, portable copies | Elevated, explicitly-invoked step (script or installer feature) applying A with rollback | Ship/point at runtimes outside `Program Files` |
| Required permissions | Attribute query only on the root object; no read, list, write, delete | None beyond the user's own directories | Same as A, applied once | None |
| Security impact | Machine-wide metadata visibility of volume roots to every AppContainer | Minimal — grants stay per-directory, per-execution | Same as A, bounded to a consented install action | Minimal |
| Admin privileges | Yes, once | No | Yes, once | No |
| Installer impact | Needs an elevated path (today `oneClick`, `perMachine:false` → none) | None; discovery only | Adds an optional elevated feature; must not be automatic | Changes where runtimes come from |
| Uninstall rollback | Remove only the added ACE (`-Remove`) | None needed | Same, scripted and verified | None |
| Multi-user | Applies to all users of the machine | Per-user, naturally isolated | Only users of that machine; grant is machine-wide | Per-user |
| Multi-volume | Must be applied per volume a project lives on | Unaffected | Same | Same |
| Compatibility | Fixes Node/npm/`git init` on that volume | Fixes *grants* only — **does not** fix the volume-root stat | Fixes both | Fixes grants only |
| Test evidence | **None** — cannot be applied or verified here | Verified: portable Node runs `node --version` under confinement | **None** — script provided, never executed | Verified as far as grants go |

**Selected:** **B as the default** (already the discovery preference; extended and tested) plus
**C as an opt-in, dry-run-by-default, reversible provisioning step** for the volume root. **A is
rejected as an automatic action** — it must never run during ordinary execution. **D alone is
insufficient** by test: the portable runtime is granted and still cannot run a script.

**Rejected outright:** `ALL APPLICATION PACKAGES:(RX)` or any read/list grant on the volume root
(unrestricted filesystem visibility to every container); pre-creating `.git` or
`--separate-git-dir` (masks the cause; measured failing); borrowing another vendor's capability SID
(privilege escalation by identity borrowing); dropping AppContainer for a restricted token (removes
filesystem confinement).

## 4. Security implications of the selected solution

- No confinement was weakened. The project root, temp tree and runtime grants are unchanged, and the
  AppContainer, Job Object, executable allowlist, environment sanitisation, credential isolation,
  budget, cancellation, revocation and network deny are untouched.
- The provisioning step adds **attribute-query only** access to a volume root. A sandboxed process
  still cannot list or read that directory, and cannot reach anything outside its granted roots.
- The grant is **machine-wide**: every AppContainer on the machine gains the same attribute access.
  That is why it is a separate, consented, reversible step rather than an app action.
- The narrower alternative — a dedicated capability SID added to the launcher's token — removes the
  machine-wide exposure but needs a launcher change and a signed rebuild, so it is documented and not
  implemented here.
- No elevated provisioning ran during this package. `icacls` output after the work is unchanged.

## 5. Files changed

| File | Change |
|---|---|
| `packages/core/src/process/runtime/shared.ts` | New: platform-neutral contract — `Plan`, `Requirements`, `Root`, `Name`, `canonical`, `inside`, `refuse`, `selectRuntimes` |
| `packages/core/src/process/runtime/windows.ts` | Moved from `runtime.ts`; adds `python`/`python3`; discovery now skips candidates that cannot be canonicalised (Store `python3.exe` alias is a reparse point); cache redirection for pip/pycache |
| `packages/core/src/process/runtime/darwin.ts` | New: macOS discovery (Homebrew both prefixes, bun/nvm/volta/pyenv/pipx, `/usr/bin`, `DEVELOPER_DIR`, Xcode developer dir), requirements and grants; **`plan()` always refuses** — discovery is not permission to execute |
| `packages/core/src/process/runtime.ts` | Rewritten as the dispatcher: `plan`/`locate`/`select`/`allows` route by `process.platform`, unknown platforms refuse |
| `packages/core/test/runtime-platform.test.ts` | New: 7 cases covering macOS refusal, discovery, cache redirection, grants, Windows Python allow/refuse, absolute-executable refusal |
| `packages/core/script/windows-provision-volume-root.ps1` | New: dry-run-default provisioning with `-Apply`/`-Remove`, exact-ACE removal, elevation check, SID/rights documented |

No launcher, protocol, policy, budget or default was changed. `bin/` remains gitignored and untouched.

## 6. Runtime compatibility results

| Runtime | Command | Result |
|---|---|---|
| Bun | `bun --version`, TS run, `bun test` | **PASS** (committed suite, re-run) |
| Node | `node --version` | **PASS** |
| Node | `node script.js` | **FAIL** — `EPERM lstat 'C:\'` (blocked on §3) |
| npm | `npm --version` | **FAIL** — same |
| npm | `npm run build`, `npm test` | **FAIL** — same |
| Git | existing repo read/write (`status`, `add`, `commit`, `log`, `diff`) | **PASS** |
| Git | `git init` | **FAIL** — `cannot lock ref 'HEAD'` |
| Git | `status` from a nested project | **FAIL** — parent stat denied (second defect) |
| PowerShell 5.1 | `$PSVersionTable.PSVersion.Major` | **PASS** (`5`) |
| cmd | `echo`, `dir`, `type`, `mkdir` | **PASS** |
| Python | `python --version` | **FAIL (unsupported)** — not resolvable before this change; now discovered if installable per-user, and `C:\Python314` produces the launcher's named `GRANT_FAILED` because a standard user cannot change its ACL |
| PowerShell 7 | `pwsh` | **NOT TESTED / unsupported** — installs under `Program Files`, ungrantable |
| macOS (all) | — | **NOT TESTED** — discovery only, no driver |

## 7. Security test results

```
packages/core: bun test test/runtime-platform.test.ts test/windows-runtime.test.ts \
                       test/windows-driver.test.ts test/sandbox-request.test.ts
→ 36 pass, 0 fail, 100 expect() calls, 6.57 s
```

Included: real AppContainer Bun `--version`/TS/`bun test`; Git read+write; read-only write denial;
outside-root read denial; unapproved-executable denial; junction rejection; driver manifest-hash
verify and fail-closed; the 7 new platform cases.

```
packages/core/script/windows-launcher-acceptance.ps1
→ SUMMARY passed=13 failed=0 DECISION=PASS
   timeout → exit 124 (1066 ms), cancellation → exit 125, junction/cross-project/protected denials,
   SECRET_IN_ENVIRONMENT, INVALID_ISOLATION
```

`bun run typecheck` (packages/core): no type errors in 1,925 files across 2 projects.

## 8. Performance

| Measurement | Value |
|---|---|
| Trivial confined command (`echo BASELINE_OK`) | 392–447 ms wall clock, end to end through the launcher |
| Short bounded command (`timeout` case, 1066 ms budget) | 1066 ms, exit 124 as specified |
| Bun `--version` under confinement | ~0.9–1.0 s including profile setup |
| Bun TS run / `bun test` under confinement | 0.9 s / 0.84 s |
| Git read+write under confinement | 1.44 s |
| Regression from these changes | None measurable — the changes are TypeScript planning code, executed before launch; `locate()` now canonicalises candidates, which is sub-millisecond per candidate |

The 0.20 s startup figure from OB-40S is consistent with these numbers for a trivial command; the
difference is per-case profile setup, not a regression.

## 9. Windows completion status

**PARTIAL.** Implemented and verified: platform-neutral runtime interfaces, Python allowlist entry
and cache redirection, discovery hardening (no reparse-point aliases), and a reversible provisioning
procedure. Blocked: Node scripts, npm and `git init`, on one decision — whether to apply the
volume-root attribute grant. The nested-project git defect (parent stat) is a separate open item.

## 10. macOS dependency status

Discovery and requirements for Bun, Node, npm, Git, `python3`, `zsh`, `bash`, `xcodebuild` and
`swift` exist and are unit-tested on this host. **No macOS execution is possible or claimed:**
`DarwinRuntime.plan()` always refuses (`isolation_unsupported`), `FilesystemIsolation.probe()`
reports `driver: "none"` on darwin, and no sandbox architecture has been approved. Nothing here
grants, spawns, or weakens anything on macOS.

## 11. Commit and PR

One commit on `feature/OB-40S-03-runtime-compatibility`; no merge, because §6 runtime compatibility
is unmet. Pushed branch status is reported in the package hand-off message.

## 12. Remaining OB-40 blockers

1. **Volume-root decision** (this package): apply the attribute grant with consent, or accept that
   Node scripts/npm/`git init` stay refused on Windows.
2. **Nested-project git walk**: `git status` inside a project whose parent is ungranted fails. Needs
   either a defined refusal or a documented project-root requirement.
3. **Launcher packaging and signing**: still not in `extraResources`, still unsigned, still no arm64
   artifact — a packaged build cannot verify.
4. **No execution gateway**: PTY, MCP, plugins, custom CLI and background execution remain
   unconfined.
5. **No default-on enforcement**: a project without a stored policy still uses the ordinary spawn.
6. **macOS**: no approved confinement architecture, no hardware evidence, no driver.
7. **Startup verification and audit**: not implemented on either platform.

### Verification plan for the approved grant (not executed)

- **W-ROOT-1** — after `-Apply`, `node script.js`, `npm --version`, `npm run build` and `git init`
  succeed inside the container; `dir C:\` still fails; a write to `C:\` still fails.
- **W-ROOT-2** — nested project: define and test the expected behaviour for `git status`.
- **W-ROOT-3** — unprovisioned host: refusal names the missing grant and the provisioning action; no
  silent workaround.
- **Rollback** — `-Remove` leaves `icacls C:\` byte-identical to the pre-provision state; a confined
  command then fails exactly as before.
