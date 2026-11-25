# OpenBots Integration Gaps

Audit date: 2026-11-25 · HEAD `0a4befa4` · read-only audit

> **Reconciled in WP-R00.** All six gaps were re-checked against `origin/main@22f00cec` and still hold:
> `createMarketplace` / `createPluginMarketplace` still have no product caller, `screenshot.ts` still declares
> `verificationStatus: Schema.Literal("not_run")`, and `plugin.install` still authorizes on the caller's own
> `approve` flag. See `doc/fix/WP-R00/WP-R00-RECONCILIATION-REPORT.md`.

## 1. Missing connections (confirmed by source tracing)

### G1 — Marketplace backend has no product caller (F15)
- `core/src/marketplace/{aggregate,official,smithery,glama,custom}.ts` and `core/src/plugin-marketplace/{aggregate,npm,git}.ts` are imported **only by their tests**.
- `grep marketplace` in `packages/protocol/src`: **0 matches**. `grep -g *.tsx marketplace` in all packages: **0 matches**.
- Consequence: no Discover sidebar, no HTTP route, no install/update/uninstall path. `installationStatus`/`installPlan` exist but nothing invokes them.
- Required: protocol group + handler + client regeneration + UI + install review flow.

### G2 — Plugin permission boundary is advisory (F14)
- `core/src/plugin/management.ts` install warning states plugins run inside the server process with workspace, network and credential access, and that no per-plugin permission manifest exists.
- Consequence: extension SDK lifecycle is real (install/enable/configure/remove, isolated host, restart), but least-privilege enforcement is not.
- Required: manifest schema, host enforcement, review UI.

### G3 — Background scheduler cannot notify outside the running UI (F17)
- Scheduler: `core/src/schedule.ts` + `server/src/schedule-ticker.ts` (10 s tick) execute in the sidecar.
- Notifications: only renderer `new Notification(...)` (`desktop/src/renderer/platform/notifications.ts`); `desktop/src/main` contains no notification implementation.
- Consequence: a schedule that fires while the window is closed runs, but the user is not notified; in-app coordinator (`app/src/shell/notifications/coordinator.ts`) needs an open client.

### G4 — Playwright automation depends on the target project's install (F02)
- `core/src/playwright/driver.ts:187-194` resolves `@playwright/test` through `createRequire(projectRoot)`.
- `@playwright/test` is not a `packages/core` dependency. It exists in this repo's workspace, so the feature works here; an arbitrary audited project without Playwright gets a tool failure.
- Required: explicit dependency probing and user-facing remediation (or bundled runtime).

### G5 — Screenshot evidence is not consumed by verification (F04/F13)
- `core/src/tool/plugin/screenshot.ts` records captures with `verificationStatus: "not_run"`.
- `core/src/session/verification.ts` reads `unit_test`, `integration_test`, `e2e_test`, `command`, `security`, git evidence types; screenshots are not a check type.
- Consequence: a visual capture is stored evidence but never satisfies or fails a verification requirement.

### G6 — Code intelligence is not connected to the repair loop (F11/INT-11)
- Code index (`findSymbols`, `findReferences`, `findCallers`, `analyzeImpact`) and investigation (`investigation.ts`) are independent.
- Nothing turns an impact/reference result into an investigation hypothesis; the loop is investigation → approved correction → retry, not analysis-driven repair.

## 2. Broken or suspected integration paths

- **Suspected (not reproduced):** UTCP connections are surfaced in the capability catalog (`core/src/capability.ts`) but `grep utcp packages/server/src` and `packages/protocol/src` return 0; configuration/creation may be confined to config-file/plugin paths. Needs a targeted product test.
- **Flaky test:** `workspace paths > npm projects > times out an npm build that does not finish` failed once in the 205-test parallel run and passed 8/8 when `build-run.test.ts` ran alone. Treat as timing sensitivity on Windows, not a product defect, until reproduced deterministically.
- **No confirmed broken product path** was found in this audit.

## 3. Tool registration observations

- 24 internal tool plugins exist under `core/src/tool/plugin/*` and are permission-gated in their `execute` paths (spot-checked `playwright`, `screenshot`, `todo`, `subagent`, `knowledge`, `build_verify`).
- Browser tools are registered dynamically from `schema/src/playwright.ts` operations and `plugin-browser/src/tools.ts`, with per-operation permission `browser`.
- `browser.*` and `playwright.*` are **two separate stacks**: Electron `WebContentsView` (desktop plugin) and a Playwright driver. They do not share a session. Any workflow that expects agent automation inside the user's embedded browser tab must use `browser.*`; `playwright.*` launches its own isolated/headed/CDP browser.

## 4. Runtime observations

- Sidecar lifecycle is real (`desktop/src/main/service/background-service.ts` → `openbots serve --service`), with registration files and sidecar credentials.
- The scheduler ticker is a scoped fiber in the server layer (`server/src/routes.ts`), so it stops when the server scope closes; it does not survive a full service stop.
- Browser auth persistence is per-session and opt-in (`Store.session(Authentication)` with an opaque profile ID), not global cookie storage.

## 5. Test coverage gaps

| Area | Gap |
|---|---|
| Browser E2E | 9 desktop browser specs + popup/packaged/zoom/metrics exist, none executed in this audit |
| Marketplace | Unit tests only; no route/UI/install tests because no product path exists |
| Notifications when closed | No test asserts background notification delivery |
| Routing history | No persisted-decision test/surface |
| Java semantics | Only tree-sitter extraction tests; no JDT/LSP semantics |
| Packaging | `electron-builder.config.test.ts` exists; no signed/notarized build executed |
| macOS | No macOS runtime evidence available on this Windows host |

## 6. Security concerns

1. **Plugin trust model (P0):** third-party plugin code runs in-process without a declared permission manifest.
2. **Marketplace install review (P1):** the preview model exists (`MarketplacePreview`) but no UI/permission review is reachable, so once wired it must gate install.
3. **Background notifications (P2):** delivery must not leak prompts/titles to the OS lock screen unchecked.
4. Positive controls verified in source: credential envelope encryption + key store, secret scrubbing, environment access audit table, sandbox capability policy with mandatory read-only denials, screenshot permission assertions, browser navigation/popup policy tests.
