# WP-R11 Final Acceptance — Secure Extension Runtime

- **Branch:** `fix/OB-extension-isolation`
- **Base:** `origin/main` at `adac6f14`
- **Startup/isolation commit:** `63ecba8fb123bf3945ec37f6ce0746969120e1f7`
- **Runtime implementation commit:** `9c804705`
- **Date:** 2026-11-24
- **Windows host:** Windows 11, `win32`
- **macOS host:** unavailable — BLOCKED

## 1. Acceptance criteria

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Explicit trusted execution context exists | **VERIFIED** | `execution-context.ts`; 47 focused tests |
| 2 | Project-scoped grants persist | **VERIFIED** | Version 2 journal round-trip |
| 3 | Privileged SDK operations enforce project authorization | **VERIFIED** | `host.allow`, policy decisions, live journal |
| 4 | Cross-project access is denied | **VERIFIED** | Runtime test: Project B traversal and junction denied |
| 5 | Revocation takes effect immediately | **VERIFIED** | Live journal read on every access; renewal cannot bypass |
| 6 | Extension updates cannot inherit new privileges | **VERIFIED** | Installation reset; pending declarations |
| 7 | Production permission Settings work | **VERIFIED (Electron)** | Production build; 7/7 settings tests |
| 8 | OB-ENV and credentials remain protected | **VERIFIED (no change)** | No credential store changed; runtime environment has no host secret |
| 9 | Audit records are generated and bounded | **VERIFIED** | Allow/deny/revoke/reset entries; 512 bound |
| 10 | Required security regression tests pass | **VERIFIED** | 47 focused, 112 extension, 3 runtime, 4 IPC, 34/34 check |
| 11 | Real Electron permission workflow passes | **NOT TESTED** | No fixture project/archive install path; 26 steps not executed |
| 12 | Electron startup succeeds | **VERIFIED (Electron)** | Production build reaches shell; 7/7 settings |
| 13 | Installed extension execution is securely isolated | **VERIFIED (Windows)** | Real AppContainer bundle execution, host-secret EPERM |
| 14 | Unauthorized direct runtime access is blocked | **VERIFIED** | Confined process; missing launcher fails closed |
| 15 | Installed renderer extensions load securely | **BLOCKED** | Renderer bundles are still not loaded |
| 16 | Filesystem boundary tests pass | **VERIFIED (Windows)** | Traversal, UNC, absolute, junction and project isolation tests |
| 17 | SDK bridge exposes all requested services | **PARTIAL** | Log, storage, filesystem and project info only; no HTTP/AI/browser/shell/document bridge |
| 18 | macOS verified | **BLOCKED** | No macOS host; execution stays disabled |
| 19 | No unresolved P0 extension security defects remain | **NO** | EXT-08 and EXT-15 remain open |

**Installed main-bundle runtime: VERIFIED on Windows.** The bundle executes in a dedicated
AppContainer process, cannot read a host secret, cannot reach Project B, cannot use a junction to
escape, and stops with its temporary tree removed. Missing launchers fail closed.

**SDK bridge: PARTIAL.** The implemented surface is capability-scoped and journal-checked, but it is
not the full set of services named in the task (HTTP/network, AI, browser automation, screenshots,
shell, context retrieval, workflows, documents and spreadsheets). Those remain unimplemented rather
than exposed unsafely.

**Renderer extensions: BLOCKED.** No installed renderer bundle is loaded.

**Full Electron permission E2E: NOT TESTED.** Unit and real-runtime tests cover authorization, but
the requested 26-step production workflow was not executed.

**WP-R11: NOT READY.** Renderer isolation, the real workflow, macOS and the broader SDK surface are
release blockers.

## 2. Checks

| Command | Result |
| --- | --- |
| `bun test src/main/extension/capabilities.test.ts src/main/extension/policy.test.ts src/main/extension/execution-context.test.ts src/main/extension/projects.test.ts src/main/extension/module.test.ts --timeout 30000` (`packages/desktop`) | 47 pass, 0 fail; 119 expects; exit 0 |
| `bun test src/main/extension --timeout 30000` (`packages/desktop`) | 112 pass, 0 fail; 295 expects; exit 0 |
| `bun test src/main/extension/runtime/runtime.test.ts --timeout 30000` (`packages/desktop`) | 3 pass, 0 fail; 14 expects; exit 0 |
| `bun test src/runtime/extension/ipc.test.ts --timeout 30000` (`packages/app`) | 4 pass, 0 fail; 9 expects; exit 0 |
| `bun typecheck` (`packages/desktop`, `packages/app`, `packages/gui-extensions`) | 0 errors each; exit 0 |
| `bun run check` (root) | 34/34 tasks; exit 0 |
| `bun run build` (`packages/desktop`) | exit 0 |
| `bunx playwright test --config e2e/settings/playwright.config.ts settings-navigation.spec.ts` (`packages/desktop`) | 7 passed; 15.3 s; exit 0 |
| `bun run verify:local` | **FAILED**; see note below |

`verify:local` failures are not passes: environment doctor (missing `pwsh`), 258 anti-slop warnings
from `lint:changed`, `@openbots/stats-app` tsc resolution errors unrelated to this change, one
unrelated app permission-status test, and 56 `tool-shell` security failures caused by missing
PowerShell and AppContainer timeouts. All extension, runtime, credential, permission, MCP, server
isolation and desktop IPC suites in that run passed. The full local report is
`.audit/verify-local-r11-runtime.md`.

The broader settings Playwright config (35 tests) includes agent-history fixtures unrelated to this
change; that suite was not rerun here. Results above are from the named settings spec.

## 3. Runtime evidence

- Launcher: `packages/core/native/windows-sandbox/bin/openbots-sandbox.exe`,
  manifest SHA-256 `c1276d232d72441fe368b886229e90b47e98b05d39fac1b597fa6ead93a76f26`,
  protocol 2, source digest `32914f60677a3ebca4689999193e01ba4c6c6ac51a9ac75228ca09100e70b1cd`.
  A fresh unsigned local compile is blocked by Smart App Control; the verified run uses the trusted
  artifact from the same source digest. CI signs the launcher.
- Runtime test: starts the real launcher, executes an installed-style bundle with
  `ELECTRON_RUN_AS_NODE=1`, asserts the injected host secret is absent, reads Project A, writes
  Project A, denies Project B by traversal and junction, denies a missing grant, and verifies cleanup
  after `stop()`.
- Path test: absolute, drive-qualified, UNC and traversal inputs are refused before disk access.
- Missing-launcher test: `create()` rejects; no unsandboxed fallback exists.

## 4. Startup evidence (EXT-13 preserved)

The per-executable version sidecars, argv CLI selection, source CLI for E2E and explicit
`openbots_CHANNEL`/`openbots_VERSION` remain unchanged. The production-built app reaches the title
bar and the settings spec passes 7/7. During this change a new startup regression was found and
fixed: the minified host chunk declared a function `t` that collided with the CommonJS shim, making
the chunk unparseable. The function was renamed and the main process is unminified until the
upstream minifier/banner collision is fixed.

## 5. Renderer and workflow status

- Installed renderer bundles: **not loaded**. No `nodeIntegration` or context-isolation weakening.
- Full 26-step permission workflow: **not executed**. The isolated profile has no fixture project
  and no install/activate fixture path. Recording unit results as this workflow would be false.

## 6. Windows / macOS

- **Windows 11:** runtime isolation, filesystem boundary, fail-closed startup, production Settings,
  build, typechecks and root check verified.
- **macOS:** **BLOCKED**; no macOS result is claimed, and installed execution remains disabled there.

## 7. Remaining blockers

1. R11-P0-EXT-08 — real 26-step Electron permission workflow not executed.
2. R11-P0-EXT-15 — installed renderer bundles not implemented.
3. SDK bridge does not yet expose HTTP/AI/browser/shell/document/workflow services.
4. macOS runtime unverified.
5. P1-01 agent-history suite not investigated.
6. Main build unminified pending the upstream rolldown collision fix.

## 8. Delivery

- **Runtime implementation commit:** `9c804705`
- **Branch:** `fix/OB-extension-isolation`, pushed to `origin`
- **PR:** [#171](https://github.com/b20vineeth/openBots/pull/171) → `main`, **draft**
- Do not merge until EXT-08 and EXT-15 close and the work is approved.
