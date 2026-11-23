# Production browser verification — WP-R05

Branch `fix/OB-browser-auth`, base `origin/main@e8211fdf`. Host Windows 10.0.26300 x64, Bun 1.4.4, Electron from
`node_modules/electron/dist`. Captured 2026-11-22.

## 1. What was executed

| Suite | Command (from the package directory) | Exit | Result |
| --- | --- | --- | --- |
| Desktop browser E2E, non-packaged | `packages/desktop`: `bun run e2e/browser/build.ts && bun ../../node_modules/@playwright/test/cli.js test --config e2e/browser/playwright.config.ts --grep-invert "packaged\|installer"` | 0 | **54 passed, 0 failed, 1.4 min** |
| Desktop browser E2E, packaged | same with `--grep "packaged\|installer"` | 1 | **0 passed, 6 failed** — `ENOENT … dist/win-unpacked/resources/openbots-cli.exe` |
| Pane and browser units | `packages/gui-extensions`: `bun test src/browser` | 0 | **86 pass, 0 fail**, 585 ms |
| Browser plugin units | `packages/plugin-browser`: `bun test test` | 0 | **91 pass, 0 fail**, 357 ms |
| Challenge detection | `packages/util`: `bun test src/authentication-challenge.test.ts` | 0 | **40 pass, 0 fail**, 11 ms |

Toolchain note: the E2E run launches the real Electron binary and the harness's `out/main/index.mjs`, which is built by
`e2e/browser/build.ts`. Building the desktop application itself is **not** required for these specs — and that build is
broken on this worktree anyway (F7: `electron-vite` only exists in the root `node_modules`; `node
../../node_modules/electron-vite/bin/electron-vite.js build` succeeds where `bun run build` fails).

## 2. Reconciliation of the reported 53 / 6 / 1

| Reported | Actual in this pass | Explanation |
| --- | --- | --- |
| 53 passed | **54 passed** | one additional case now exists in the suite; all non-packaged scenarios pass |
| 6 failed | **0 failed non-packaged**, **6 failed packaged** | every failure is a packaged scenario without a packaged build (`openbots-cli.exe` ENOENT), not a browser defect |
| 1 skipped | **0 skipped** | no scenario is skipped in this configuration |

The flaky scenarios from WP-F05 did not reproduce: *typing then Enter submits* and *a popup that cannot load shows an
error and can retry* both passed, the latter inside the full suite. That is one clean run each, not proof of stability;
see `STRESS-TEST-REPORT.md`.

## 3. Which production code the E2E actually exercises

The harness (`packages/desktop/e2e/browser/src/main.ts`, 749 lines) imports and drives:

- `gui-extensions/src/browser/chromium.ts` → `createBrowserPage` (real `WebContentsView`, navigation, zoom, input);
- `gui-extensions/src/browser/popup.ts` → `createBrowserPopups` (real popup manager).

It does **not** exercise:

| Production surface | Why not |
| --- | --- |
| `browser/pane.ts` → `createBrowserPane` (794 lines) | the harness builds its own session map, layout and tab state |
| `browser/panel.tsx` | the harness renders its own renderer entry |
| `browser/ipc.ts` | the harness registers its own channels |
| `browser/auth.ts` partition policy | the harness uses `harness-<session>-<tab>` partitions, so `openbots-browser-<profile>` is never exercised end-to-end (it is unit-tested) |
| `browser/restore.ts`, `browser/history.ts` | not driven |

This is BR-01/BR-02 as it still stands: navigation, popups and page behaviour are verified through production code, while
the pane, panel and IPC layer are not. Replacing the harness with the shipped pane is a refactor of both the harness and
the pane's composition (it needs the Instance, embeds and layouts the app supplies), not a defect patch.

## 4. Verdict

Non-packaged browser behaviour is verified against production navigation and popup code on Windows. The production pane,
panel, IPC layer, packaged browser and real identity providers are **not** verified.
