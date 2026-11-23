# WP-R11 Windows Verification

Host: Microsoft Windows 11 Home, version 10.0.26300, x64, 15.72 GB RAM, Bun 1.4.4, Node 24.14.1.
Candidate `6810d830`, worktree `.worktrees/OB-r11-closure` (path contains no missing drive letter).

## Verified

| Item | Evidence | Result |
| --- | --- | --- |
| Electron startup | `packages/desktop`: `bun run test:e2e:lifecycle` launches the built app twice; `[electron] granted ALL APPLICATION PACKAGES …` then scenario runs | **VERIFIED** |
| Application process termination on crash | `lifecycle.spec.ts` — SIGKILL to the launched PID, process gone, backend port released | **VERIFIED** |
| Own shutdown path | `quit.spec.ts` — "a normal quit ends the application process by itself" (982 ms) | **VERIFIED** |
| AppContainer launcher build | `packages/core`: `bun run build:sandbox-launcher` → `openbots-sandbox.exe` (39,424 bytes), manifest, sha256 `ac955f02…6e92` | **VERIFIED** |
| AppContainer enforcement status | `FilesystemIsolation.probe()` reports `driver: "windows-appcontainer"`, `enforced: true` once verified; `require` succeeds only in that state | **VERIFIED (probe + unit)** |
| Packaged launcher delivery | `electron-builder.config.ts`: `beforePack: buildSandboxLauncher`, `win.extraFiles` copies exe + manifest beside the app, `afterSign: provisionSandboxManifest` re-hashes the signed bytes; missing file fails the build | **VERIFIED (configuration)** |
| Filesystem operations / project folders | `bun test test/project-folders.test.ts test/project-folders-security.test.ts` → 51 pass | **VERIFIED (test)** |
| Search and cancellation | ripgrep + cancellation suites → 20 pass (after provisioning `rg`) | **VERIFIED (test)** |
| `bun run check` on Windows | 34/34 tasks, exit 0 | **VERIFIED** |
| No `W:` drive dependency in the integration worktree | worktree under `D:\app\proj\…`; launcher discovery uses `process.execPath`, `process.cwd()` and a module-relative path, never a fixed drive | **VERIFIED (source)** |

## Partial / open

- **Sandbox launcher watchdog lifecycle:** 3 of 4 tests pass; "does not let a settled execution's watchdog
  stop a later one" intermittently reports a healthy execution as `launcher_watchdog_timeout`. A real
  per-execution watchdog race, not a launcher-missing problem (D11).
- **Electron UI workflows** (chat, model selector, provider health, queue controls, To-Do/File
  Activity/Task Replay, extensions UI, browser tabs, OAuth, MCP/UTCP, multi-agent routing) were **not
  driven**. Only the two lifecycle scenarios above ran.
- **Packaged installer contents** were verified by configuration and build steps, not by installing an
  NSIS package and launching it.
- Signed launcher / Smart App Control behavior was not exercised; the development build is unsigned and
  the driver fails closed with `launcher_blocked` if a code-integrity policy refuses it.

## Not tested

Windows clipboard/browser-tab integration, window controls, real provider authentication, and AppContainer
network denial against a live workload are **NOT TESTED** in this pass.
