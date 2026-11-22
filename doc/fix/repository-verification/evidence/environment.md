# Environment doctor — FAIL

Generated: 2026-11-22T21:17:03.710Z

- Host: win32 10.0.26300 x64, Bun 1.4.4, Node 26.3.0, 12 CPU(s)
- Memory: 15.7 GiB total, 1.3 GiB free (required total 8.0 GiB)
- Disk: 98.1 GiB free on the repository drive (required 10.0 GiB)
- Summary: 14 pass, 2 warn, 2 fail, 0 skip

### runtime

| Requirement | Detected | Expected | Status | Reason | Remediation |
| --- | --- | --- | --- | --- | --- |
| Node.js | v24.14.1 | >=22.12.0 | PASS | engines.node is >=22.12.0 | Install Node >=22.12.0 (or newer) and put it on PATH. |
| Bun | 1.4.4 | 1.4.4 | PASS | packageManager pins bun@1.4.4 | Install bun@1.4.4; the repository's scripts run under that version. |

### toolchain

| Requirement | Detected | Expected | Status | Reason | Remediation |
| --- | --- | --- | --- | --- | --- |
| Git with worktree support | git version 2.56.0.windows.2 | git worktree list succeeds | PASS | every work package is developed in an isolated worktree | Install Git and ensure `git worktree list` runs inside the repository. |
| PowerShell Core (pwsh) | not found | pwsh on PATH | FAIL | the PowerShell oracle skips itself without pwsh, and the Windows installer suite fails | Install PowerShell 7 (`winget install Microsoft.PowerShell`) and reopen the shell. |
| Windows PowerShell 5.1 | 5.1.26100.9818 | in-box Windows PowerShell | PASS | some Windows scripts fall back to the in-box shell when pwsh is absent | Enable the Windows PowerShell feature; it ships with supported Windows versions. |
| Ripgrep executable | not found | rg on PATH, as the search workflow installs it | FAIL | the managed binary is downloaded at runtime, so a cold, offline host cannot run the search suites | Install ripgrep (`winget install BurntSushi.ripgrep.MSVC` or `choco install ripgrep`) and reopen the shell. |

### dependencies

| Requirement | Detected | Expected | Status | Reason | Remediation |
| --- | --- | --- | --- | --- | --- |
| Electron runtime | 44.9.1 | 44.9.1 | PASS | packages/desktop pins 44.9.1 | Run `bun install --frozen-lockfile` at the repository root; Electron is a trusted dependency. |
| Installed workspace dependencies | installed with the local toolchain | bun.lock present and `bun install --frozen-lockfile` completed | PASS | the lockfile is the single dependency definition | Run `bun install --frozen-lockfile`; do not change the lockfile to work around a linker failure. |
| Dependency installation consistency | lockfile satisfied | `bun install --frozen-lockfile --dry-run` exits 0 | PASS | a lockfile that no longer matches the manifests makes every later result unreproducible | Run `bun install --frozen-lockfile`; if it still fails, record the exact linker error before changing anything. |

### platform

| Requirement | Detected | Expected | Status | Reason | Remediation |
| --- | --- | --- | --- | --- | --- |
| Windows SDK | not found | Windows 10/11 SDK | WARN | needed for native modules and the Windows confinement launcher, not for Bun unit tests | Install the Windows SDK through the Visual Studio Build Tools installer. |
| MSVC build tools | not found | C++ build tools for native dependency rebuilds | WARN | node-pty and other native modules fall back to prebuilt binaries when the toolchain is absent | Install Visual Studio Build Tools with the Desktop development with C++ workload. |
| Optional platform executables | sh, bash | sh/bash for POSIX suites, hg for the VCS suite; each absent tool skips its cases | PASS | the absent tools skip their cases, so this host proves less than a POSIX host | Install Git Bash or WSL and Mercurial, or report the skipped cases as a platform limitation. |

### resources

| Requirement | Detected | Expected | Status | Reason | Remediation |
| --- | --- | --- | --- | --- | --- |
| Available memory | 15.7 GiB total, 1.3 GiB free | >= 8.0 GiB total | PASS | typecheck, packaging and parallel tests peak well above a single build's working set | Close unused applications, or lower concurrency with `bun run verify:local --concurrency=1`. |
| Free disk on the repository drive | 98.1 GiB | >= 10.0 GiB | PASS | dependency installs, Electron packaging and build outputs share this drive | Free space on the repository drive, or move the worktree to a larger volume. |

### ports

| Requirement | Detected | Expected | Status | Reason | Remediation |
| --- | --- | --- | --- | --- | --- |
| Development ports | 3000, 6006 free | configured development ports free before an isolated run | PASS | a test that binds a fixed port fails on collision but passes alone, which is a flake, not a product defect | Stop the process that owns the port, or run the suite with its documented isolated-port override. |

### processes

| Requirement | Detected | Expected | Status | Reason | Remediation |
| --- | --- | --- | --- | --- | --- |
| OpenBots-owned processes | none | no leftover service or desktop process between runs | PASS | a leftover installed backend or desktop process keeps its registration and lock, which changes the next cold-start result; source-run development processes are not attributed | Inspect and stop only the listed OpenBots executables; the doctor never terminates them. |

### temporary

| Requirement | Detected | Expected | Status | Reason | Remediation |
| --- | --- | --- | --- | --- | --- |
| Stale OpenBots temporary directories | none older than 24h | no OpenBots temporary directory older than 24h | PASS | a stale isolated home can keep a socket, database or registration that a later run then reads | Review the listed directories and remove only the ones a failed run owns. |

### sandbox

| Requirement | Detected | Expected | Status | Reason | Remediation |
| --- | --- | --- | --- | --- | --- |
| Sandbox drive mappings | none | no dangling mapping; active mappings owned by a running sandbox | PASS | a drive letter left behind by a crashed sandbox can be assigned to a later run's scratch root | Remove only dangling mappings with `subst <drive>: /D` after confirming no OpenBots process uses them. |

## Notes

- A `warn` never fails the doctor; a `fail` does.
- The doctor is read-only. It never terminates a process or deletes a temporary directory.
