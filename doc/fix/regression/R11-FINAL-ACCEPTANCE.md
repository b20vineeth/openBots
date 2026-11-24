# WP-R11 Final Acceptance — Startup, Extension Isolation and Permissions

- **Branch:** `fix/OB-extension-isolation`
- **Base:** `origin/main` at `adac6f14`
- **Implementation commit:** `63ecba8fb123bf3945ec37f6ce0746969120e1f7`
- **Date:** 2026-11-23
- **Windows host:** Windows 11, `win32`
- **macOS host:** unavailable — BLOCKED

## 1. Acceptance criteria

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Explicit trusted execution context exists | **VERIFIED (unit)** | `execution-context.ts`; 47 focused tests |
| 2 | Project-scoped grants persist | **VERIFIED (unit)** | Version 2 journal round-trip |
| 3 | Privileged SDK operations enforce project authorization | **VERIFIED (unit)** | `host.allow`, policy decisions, live revocation |
| 4 | Cross-project access is denied | **VERIFIED (unit)** | Context/project isolation tests |
| 5 | Revocation takes effect immediately | **VERIFIED (unit)** | Live journal read on every access; renewal cannot bypass |
| 6 | Extension updates cannot inherit new privileges | **VERIFIED (unit)** | Installation reset and pending declarations |
| 7 | Production permission Settings work | **VERIFIED (Electron)** | Production build opened Extensions; 7/7 settings tests |
| 8 | OB-ENV and credentials remain protected | **VERIFIED (no change)** | No credential store changed; no secret logging added |
| 9 | Audit records are generated and bounded | **VERIFIED (unit)** | Allow/deny/revoke/reset entries; 512 bound |
| 10 | Required security regression tests pass | **VERIFIED** | 47 focused, 109 extension, 4 IPC, 34/34 check |
| 11 | Real Electron permission workflow passes | **BLOCKED / NOT TESTED** | Installed execution is blocked; no project fixture |
| 12 | Electron startup succeeds | **VERIFIED (Electron)** | Two launches, title bar reached, 7/7 settings |
| 13 | Installed extension execution is securely isolated | **BLOCKED** | No verified process boundary; execution disabled, not isolated |
| 14 | Unauthorized direct runtime access is blocked | **VERIFIED (unit + code path)** | Installed bundle never evaluated; Electron/Node imports refused |
| 15 | No unresolved P0 extension security defects remain | **NO** | Isolated execution and the permission workflow remain open |
| 16 | macOS verified | **BLOCKED** | No macOS host |

**Project-scoped extension permissions: PARTIAL.** Enforcement, persistence, audit, production
Settings and startup are verified. The required Electron permission workflow and installed extension
isolation are not.

**WP-R11: NOT READY.** The isolation and real-workflow blockers are release-blocking, and the other
WP-R11 criteria were not re-verified in this task.

## 2. Checks

| Command | Result |
| --- | --- |
| `bun test src/main/extension/capabilities.test.ts src/main/extension/policy.test.ts src/main/extension/execution-context.test.ts src/main/extension/projects.test.ts src/main/extension/module.test.ts --timeout 30000` (`packages/desktop`) | 47 pass, 0 fail; 119 expects; exit 0 |
| `bun test src/main/extension --timeout 30000` (`packages/desktop`) | 109 pass, 0 fail; 281 expects; exit 0 |
| `bun test src/runtime/extension/ipc.test.ts --timeout 30000` (`packages/app`) | 4 pass, 0 fail; exit 0 |
| `bun typecheck` (`packages/desktop`, `packages/app`, `packages/gui-extensions`) | 0 errors each; exit 0 |
| `bun run check` (root) | 34/34 tasks; 0 errors; exit 0 |
| `bunx playwright test --config e2e/settings/playwright.config.ts settings-navigation.spec.ts` (`packages/desktop`) | 7 passed; 11.2 s; exit 0 |
| `node node_modules/electron-vite/bin/electron-vite.js build` | exit 0 |

The broader settings Playwright config (35 tests) also includes agent-history fixtures unrelated to
this change; that run failed before reaching this spec and was stopped. Results above are from the
named settings spec, not the whole config.

## 3. Startup evidence

Root cause: two executables shared `openbots-cli.version`; the isolated dev binary was a stale
`0.0.0-phase-1-verification-202611131931` build while the sidecar described
`0.0.0-main-202611151406`, and E2E preferred that binary. The desktop staged it under the wrong
version and waited for a registration it never writes.

Repair: one version sidecar per executable, explicit `--openbots-cli-dev` argv selection, source CLI
for E2E, and explicit `openbots_CHANNEL`/`openbots_VERSION` for the isolated backend.

Verified: the production-built app reaches the title bar in both isolated runs, the settings spec
passes 7/7, and the owned backend stops with its port released.

## 4. Extension isolation

`isolation.ts` reports `blocked`: this build has no verified process boundary for untrusted code.
`host.ts` therefore refuses to evaluate an installed main bundle and refuses its Ipc. `module.ts`
allows only the extension SDK modules; Electron and Node builtins are refused at archive validation
and evaluation. Settings reports the blocked state.

The Windows AppContainer and macOS VM drivers were evaluated. Both are verified one-shot command
launchers (stdin request, file output), not a host for a stateful SDK bridge, so they were not
adapted by weakening their protocols. This closes unsandboxed execution but does not deliver
isolation; R11-P0-EXT-14 remains open.

## 5. Production Settings

The extension page is registered in production, has a navigation entry, and shows installed
extensions, declarations, application/project grants and denials, project selection, revocation and
isolation status. Developer-only diagnostics remain gated by `import.meta.env.DEV`.

Screenshot: `doc/fix/regression/evidence/extensions-settings-production.png`.

## 6. Electron permission workflow

Steps that require executing an installed extension were **NOT TESTED**. The production app, real
backend, Settings page and startup were exercised. An installed archive is refused before evaluation,
and the isolated profile has no projects to scope grants to. Recording unit results as the workflow
would be false.

## 7. Windows / macOS

- **Windows 11:** startup, production Settings, extension tests, IPC tests, typechecks, root check,
  production build and Electron settings spec verified.
- **macOS:** **BLOCKED**; no macOS result is claimed.

## 8. Remaining blockers

1. R11-P0-EXT-14 — isolated installed execution is not implemented; archives are disabled.
2. R11-P0-EXT-08 — real permission workflow not executed.
3. Renderer bundles are not supported.
4. Canonical path/symlink tests for extension accessors were not re-run.
5. macOS is unverified.
6. The pull request is a draft and must not merge until the blockers above are closed.

## 9. Delivery

- **Implementation commit:** `63ecba8fb123bf3945ec37f6ce0746969120e1f7`
- **Branch:** `fix/OB-extension-isolation`, pushed to `origin`
- **PR:** [#171](https://github.com/b20vineeth/openBots/pull/171) → `main`, **draft**
- Mark ready only after isolated execution and the real permission workflow pass.
