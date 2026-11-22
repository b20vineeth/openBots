# Environment requirements — WP-R01

Every value below is derived from repository configuration, not chosen here. The doctor
(`bun run doctor`) evaluates each requirement and reports the requirement, the detected value, the expected
value, a status, the reason and a remediation.

## 1. Sources of truth

| Requirement | Source in the repository | Value |
| --- | --- | --- |
| Node.js (application runtime) | root `package.json` → `engines.node` | `>=22.12.0` |
| Node.js (CI and local mirrors) | `.github/actions/setup-bun/action.yml`, `.github/workflows/test.yml` | `24` |
| Node.js (Node distribution build) | `.github/workflows/test.yml` → `Setup Node build runtime` | `26.4.0` |
| Bun | root `package.json` → `packageManager` | `1.4.4` |
| Electron | `packages/desktop/package.json` → `devDependencies.electron` | `44.9.1` |
| Playwright / Chromium | root catalog `@playwright/test` and the browser cache | `1.60.0` |
| ripgrep | `.github/workflows/test.yml` → `search-platforms` installs it | on `PATH` |
| PowerShell Core | `packages/core/test/shell-scan/powershell-runtime.test.ts` gates on `pwsh`; the desktop installer suite requires it | `pwsh` on `PATH` |
| Git | every work package is developed in a worktree | `git worktree` available |
| Memory | the recorded baseline host (`doc/fix/baseline/2e70336124b1/environment.md`) | `>= 8 GiB` total (`OPENBOTS_MIN_MEMORY_MB`) |
| Disk | dependency store, Electron packaging and build outputs share one drive | `>= 10 GiB` free (`OPENBOTS_MIN_DISK_MB`) |
| Development ports | `packages/app/vite.config.ts` (3000), `packages/storybook` (`-p 6006`) | free before an isolated run (`OPENBOTS_VERIFY_PORTS`) |

The two resource thresholds and the port list are the only values with an environment override; the rest are
read from the files named above on every run.

## 2. Checks implemented

| Check id | Category | Status rule |
| --- | --- | --- |
| `node` | runtime | fail when absent or outside `engines.node` |
| `bun` | runtime | fail when absent or outside the `packageManager` minor range |
| `git` | toolchain | fail when `git worktree list` fails |
| `powershell-core` | toolchain | fail on Windows, warn elsewhere when `pwsh` is absent |
| `windows-powershell` | toolchain | warn when the in-box 5.1 shell is absent |
| `ripgrep` | toolchain | fail when neither `PATH` nor the packaged resource provides it |
| `electron` | dependencies | fail when the package cannot be resolved or read |
| `windows-sdk` | platform | warn when the Windows SDK directory is absent |
| `build-tools` | platform | warn when the Visual Studio installer is absent |
| `memory` | resources | warn under the configured total |
| `disk` | resources | fail under the configured free space |
| `dependencies` | dependencies | fail when `bun.lock`, `node_modules` or the local oxlint binary is absent |
| `lockfile-consistency` | dependencies | warn when `bun install --frozen-lockfile --dry-run` would change the install |
| `development-ports` | ports | warn naming every occupied port |
| `stale-processes` | processes | warn naming every installed OpenBots executable still running |
| `temporary-directories` | temporary | warn for OpenBots temp directories older than 24h |
| `sandbox-drives` | sandbox | warn for a dangling `subst` mapping |
| `platform-executables` | platform | warn when `sh`/`bash` are absent (their cases skip) |

Ownership rule: a process is attributed to OpenBots only when its executable is `openbots`/`openbots.exe` (or
`OpenBots.exe` for the desktop). A `bun`/`esbuild` child that merely contains the repository path is **not**
attributed, and a source-run development process is left to its owner. The doctor never terminates a process
or deletes a file.

## 3. Low-memory levers

| Need | Supported lever |
| --- | --- |
| Fewer parallel packages | `bun run verify:local --concurrency=1` (or `--sequential`) |
| oxlint allocator panic | **no thread lever works**: `--threads=1` on a single file still panicked at 2.6 GiB free. Free memory or use a larger host |
| Explicit heap for Node build steps | `OPENBOTS_BUILD_MEMORY_MB=4096` |
| Longer per-command budget | `bun run verify:local --timeout=3600` |
| Fewer Bun test workers in one package | `bun test --concurrency=<n>` when invoking the suite directly |

## 4. Observed host (this verification)

| Field | Value |
| --- | --- |
| OS | Windows `10.0.26300` x64 |
| Node | `v24.14.1` (satisfies `>=22.12.0`; below the `26.4.0` Node build job) |
| Bun | `1.4.4` |
| Git | `2.56.0.windows.2` |
| Electron | `44.9.1` installed in `packages/desktop/node_modules` |
| PowerShell Core | **absent** (in-box 5.1 present) |
| ripgrep | **absent** from `PATH` and from the packaged resource directory |
| Windows SDK / MSVC | **absent** |
| Memory | 15.7 GiB total, 1.5 GiB free during verification |
| Disk | 98.1 GiB free |
| Playwright browsers | **absent** |

The machine-readable equivalents are `.audit/environment.json` and `.audit/environment.md`, produced by
`bun run doctor --json .audit/environment.json`.
