# Popup lifecycle — WP-R05

Branch `fix/OB-browser-auth`, base `origin/main@e8211fdf`. Host Windows 10.0.26300 x64. Captured 2026-11-22.

## 1. Implementation (reused, not replaced)

`packages/gui-extensions/src/browser/popup.ts` → `createBrowserPopups` owns popup windows:

- a `window.open()` / `target="_blank"` request reaches it as `setWindowOpenHandler`;
- an approved window opens a managed popup with the same `WebContentsView` construction as a tab
  (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `popup.ts:81-83`);
- `opener` / `window.opener` relationships are left to Chromium so `postMessage` between parent and child works
  unmodified;
- popup close, parent restore and error/retry are handled in the same module.

## 2. Executed scenarios

All popup scenarios come from `packages/desktop/e2e/browser/popup.spec.ts` and the popup cases in
`acceptance.spec.ts`, run through the real Electron application:

| Scenario | Result |
| --- | --- |
| an approved `window.open()` opens a managed popup with browser chrome | **pass** |
| a denied window open does not create a popup | **pass** |
| `target="_blank"` renders as a managed popup rather than an unmanaged window | **pass** |
| a popup that cannot load shows an error and can retry | **pass** (also inside the full suite, where it previously failed) |
| popup close returns control to the parent tab | **pass** |

Full suite: **54 passed, 0 failed** (`PRODUCTION-BROWSER-VERIFICATION.md`).

## 3. Not verified

- Nested popups (a popup opening a popup) — no scenario.
- Multiple simultaneous popups — no scenario.
- OAuth popup completion (`postMessage` back to the opener after a redirect) — no deterministic identity provider.
- Cross-origin popup restrictions — not asserted.
- The harness's popup panels are its own composition; `pane.ts`'s popup placement is unit-adjacent but not driven here.

## 4. Security note

Popup permission handling stays in the existing approval path: the window-open handler is asked before a window is
created, and a denial creates nothing. No browser security switch is relaxed anywhere in this module.
