# WP-R11 Final Acceptance — Project-Scoped Extension Permissions

- **Branch:** `feature/OB-project-permissions`
- **Base:** `origin/main` at `b11fac9d`
- **Implementation commit:** `79b56869cf9afb5dd4455758fbd1f23ad2563b8d`
- **Evidence commit:** `714879fd` (documentation and evidence)
- **Date:** 2026-11-23
- **Windows host:** Windows 11, `win32`
- **macOS host:** unavailable — BLOCKED

## 1. Acceptance criteria

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Explicit trusted execution context exists | **VERIFIED (unit + typecheck)** | `execution-context.ts`; `execution-context.test.ts` (9 tests) |
| 2 | Project-scoped grants persist | **VERIFIED (unit)** | Version 2 journal; round-trip test; `bun run check` |
| 3 | Backend capability enforcement works | **PARTIAL** | Enforced for SDK access in `host.allow` / `host.call`; installed main bundles can bypass the SDK (see section 5, R11-P0-EXT-14) |
| 4 | Cross-project access is denied | **VERIFIED (unit)** | Capability and context isolation tests |
| 5 | Revocation takes effect | **VERIFIED (unit)** | Live `verify` closure; next access denied |
| 6 | Extension updates cannot silently inherit new privileges | **VERIFIED (unit)** | New permission stays pending; project approvals reset per installation |
| 7 | Permission UI works | **PARTIAL** | Implemented in Settings → Extensions; typechecked and built; not clicked through in Electron |
| 8 | OB-ENV remains protected | **VERIFIED (no change)** | No credential store or secret surface changed; `credential.reference` is project-scoped |
| 9 | Audit records are generated | **VERIFIED (unit)** | Journal records scope, project, invocation, reason, time; bounded at 512 |
| 10 | Focused security tests pass | **VERIFIED** | 41/41 focused; 103/103 extension suite; 4/4 app IPC |
| 11 | Real Electron permission workflow passes | **BLOCKED / NOT TESTED** | Electron harness cannot reach renderer startup; see section 3 |
| 12 | No unresolved P0 security defects remain | **PARTIAL** | Open P0: installed main code can bypass the SDK; Electron harness blocked; macOS unverified. See `DEFECT-TRACKER.md` |

**Project-scoped extension permissions: PARTIAL.** Backend model, persistence, enforcement,
audit and UI code are implemented and pass unit/type/build checks. The required Electron
permission workflow and macOS verification were not executed, so the P0 is not VERIFIED.

**WP-R11: NOT READY.** Project-scoped permissions are not fully verified, and the remaining
release-blocking acceptance criteria for WP-R11 were not re-run in this task.

## 2. Checks and exact results

Run on Windows 11 from the directory named.

| Command | Result |
| --- | --- |
| `bun test src/main/extension/capabilities.test.ts src/main/extension/policy.test.ts src/main/extension/execution-context.test.ts src/main/extension/projects.test.ts --timeout 30000` (`packages/desktop`) | 41 pass, 0 fail; 101 expects; exit 0 |
| `bun test src/main/extension --timeout 30000` (`packages/desktop`) | 103 pass, 0 fail; 263 expects; 9 files; exit 0 |
| `bun test src/runtime/extension/ipc.test.ts --timeout 30000` (`packages/app`) | 4 pass, 0 fail; exit 0 |
| `bun typecheck` (`packages/desktop`) | 0 errors, 2,868 files; exit 0 |
| `bun typecheck` (`packages/gui-extensions`) | 0 errors, 1,173 files; exit 0 |
| `bun typecheck` (`packages/app`) | 0 errors, 1,780 files; exit 0 |
| `bun run lint` (root) | 0 errors; 59,862 pre-existing warnings across worktrees; exit 0 |
| `bun run check` (root) | 34/34 tasks successful; exit 0 |
| `bun run build` (`packages/desktop`) | Electron main/preload/renderer built; exit 0 |

## 3. Electron evidence

A production Electron build was generated and the repository's real Electron/Playwright settings
suite was launched against it.

- **Screenshot:** the startup-failure screen is preserved at
  `doc/fix/regression/evidence/electron-startup-blocked.png`. A permission-page screenshot was not
  captured because the page is development-only and the app never reached the interface.
- **Permission workflow (task section 10):** **NOT TESTED.** The page is registered only when
  `import.meta.env.DEV` is true (`packages/app/src/settings/shell.tsx`), and the E2E harness loads
  the production build. Installed archives also cannot load a renderer bundle yet
  (`packages/desktop/src/main/extension/manager.ts`), so there is no fixture that can execute an
  installed extension's project-scoped operation through the app.
- **Startup/settings smoke:** executed with
  `bunx playwright test --config e2e/settings/playwright.config.ts settings-navigation.spec.ts --reporter=line`
  in `packages/desktop`. Result recorded below.

### Smoke result

**FAILED — environment blocker, not an extension regression.**

```
settings-navigation.spec.ts:85  expect(locator('[data-slot="titlebar-v2"]')).toBeVisible()
                                Timeout 90000ms; element(s) not found
Renderer log:  [desktop-startup] startup failed
App screen:    "Couldn't start OpenBots — Startup is taking longer than expected."
Main log:      v2 CLI version bundled 0.0.0-main-202611151406
Backend:       service-phase-1-verification.json reports
               version 0.0.0-phase-1-verification-202611131931 on the port the app elected
```

The desktop stages its own CLI (`0.0.0-main-202611151406`) but the elected background
service registers an older build (`0.0.0-phase-1-verification-202611131931`), so the renderer's
startup handshake never completes. The failure happens before the app interface mounts, and
before any extension code or the new `bindProject` call runs. A second run with a fresh isolated
profile and the orphaned backend removed reproduced the same timeout.

The startup-failure screenshot is preserved at
`doc/fix/regression/evidence/electron-startup-blocked.png`. The full Playwright log is
`.tmp/e2e-settings.log` (untracked).

Isolated backend/CLI version alignment is required before the Electron permission workflow can be
executed on this host.

## 4. Windows / macOS

### Windows 11

- Application build: **VERIFIED** (`bun run build`, exit 0).
- Project-scoped permission model, persistence and backend denial: **VERIFIED** by unit tests.
- Permission UI: **COMPILED AND BUILT**, not clicked through in Electron.
- Grant persistence across restart: **VERIFIED** at the journal serialization layer, not through an
  Electron restart.
- Concurrent project isolation: **VERIFIED** at the AsyncLocalStorage layer.
- Sandbox enforcement: **NOT RE-RUN** for this change; no sandbox policy code changed.
- Restart recovery: **NOT TESTED** through Electron.

### macOS

**BLOCKED.** No macOS hardware was available. No macOS result is claimed. The new code touches
`node:async_hooks` and `node:crypto`, both platform-neutral, and the desktop build is
platform-specific, so macOS still needs an actual run.

## 5. Remaining gaps

1. **Trust boundary (P0).** `packages/desktop/src/main/extension/module.ts` evaluates an installed main
   bundle in the desktop main process and allows `imports.main` to name `electron` and Node builtins
   (`mainImportAllowed`). The manifest can therefore obtain `fs`, `child_process`, `ipcMain` or
   `shell`, and `process.getBuiltinModule` / `module.constructor` can load a builtin even if the
   import list were restricted. Capability grants constrain code that uses the extension SDK; they
   are not a sandbox against a malicious installed main bundle. Real enforcement needs installed
   code in an isolated utility process or worker with a restricted loader. This predates this
   change and is recorded as R11-P0-EXT-14; it must be resolved before describing extension
   capabilities as a security boundary.
2. Electron permission workflow (grant A → allow → switch B → deny → approve B → revoke A → deny →
   restart → persist → disable → deny) was not executed; the harness is blocked before startup.
3. The permission page is development-only; enabling it in packaged builds is a separate product
   decision.
4. Installed extensions cannot load renderer bundles yet. When they can, the renderer host must
   apply the same project capability check to files, browser automation, screenshots and embeds.
5. macOS verification.
6. No PR was created from this host; `gh` is not installed. The branch is pushed and the compare
   URL is below.

## 6. Delivery

- **Implementation commit:** `79b56869cf9afb5dd4455758fbd1f23ad2563b8d`
- **Evidence commit:** `714879fd`
- **Branch:** `feature/OB-project-permissions`
- **Push:** succeeded; `origin/feature/OB-project-permissions` was created and tracks the local branch.
- **PR:** not created by this run. Compare URL:
  `https://github.com/b20vineeth/openBots/compare/main...feature/OB-project-permissions?expand=1`
