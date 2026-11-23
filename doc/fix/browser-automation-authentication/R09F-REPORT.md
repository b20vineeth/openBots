# WP-R09F — built-in browser stabilization

Branch `fix/OB-browser`, rebased onto `origin/main@a7150b85` (the merges of WP-R09D #151 and WP-R09E #152). Host
Windows 11 x64, Bun 1.4.4, Electron 44.9.1.
Captured 2026-11-23. Every result below comes from this branch on this host.

## 1. What this package changed

WP-R05's report (`PRODUCTION-BROWSER-VERIFICATION.md` §3) states the gap precisely: the browser E2E drove
`createBrowserPage` and the popup manager through `e2e/browser/src/main.ts`, a harness with **its own session map,
layout, tab state and `harness-<session>-<tab>` partitions**, so `pane.ts`, `panel.tsx`, `ipc.ts`, `restore.ts` and
`history.ts` — and the `openbots-browser-<profile>` partition policy in `auth.ts` — were never exercised end to end.

This package adds a second, independent suite that launches the **shipped application**:

```
packages/desktop/e2e/browser-app/playwright.config.ts
packages/desktop/e2e/browser-app/browser-app.spec.ts
packages/desktop/package.json → "test:e2e:browser-app"
```

The spec uses the same isolated backend and deterministic provider as the other application suites
(`e2e/support/backend.ts`, `e2e/support/quote-provider.ts`, `e2e/quote/harness`), so the only thing it supplies is a
local HTTP site. Everything else is production code: the desktop main process, the gui-extension host, the browser
extension's renderer model, `panel.tsx`, the pane IPC and the native `WebContentsView`s.

Scenarios, and the surfaces each one now covers:

| Test | Covers | Assertion |
|---|---|---|
| BT-01 | `renderer.tsx` open command → `model.openURL` → `panel.tsx` address field → pane → Chromium | the pane appears, the address field holds the URL, and the production `WebContentsView` reports the fixture's document title |
| BT-05 / BT-06 | pane back and reload controls → `chromium.ts` navigation history | the address returns to the previous page and the reloaded view finishes loading |
| BT-07 | page `window.open` → popup interception → managed tab | the popup becomes a sibling `WebContentsView` that **shares its opener's Electron session** and no second `BrowserWindow` is created |

### A correction the suite forced

The first version of the spec asserted the loaded page's text inside `#browser-panel`. It failed, correctly: the page is
a native view composited **over** the panel, so the panel's DOM never contains page content. Assertions on page content
must read Chromium state (`getURL`, `getTitle`, `isLoading`) or the pane's own address value. Any future test that
looks for website text in the panel DOM is testing an assumption, not the browser.

## 2. Verification

| Command (package directory) | Result |
|---|---|
| `packages/desktop`: `bun run test:e2e:browser-app` | **3 passed, 0 failed** (10.7 s after the electron-vite build) |
| `packages/gui-extensions`: `bun test src/browser` | 86 pass, 0 fail |
| `packages/plugin-browser`: `bun test test` | 91 pass, 0 fail |
| repo root: `bun run check` | 34/34 tasks successful |

Evidence: `doc/audit/screenshots/browser-app/20261123T051237Z-41fd039/` — `bt-01--browser-open`, `bt-01--browser-loaded`,
`bt-05--browser-history`, `bt-07--browser-popup` (PNG + JSON, with `manifest.json` and `run.json` naming commit
`41fd0396`). These are current-candidate screenshots of the shipped application, captured after the rebase; nothing is
reused from an earlier commit.

## 3. Requirement status

| ID | State |
|---|---|
| BR-01 actual application browser automation | **Partially verified** — navigation, back, reload and popup adoption now run in the shipped application |
| BR-02 tab management | **Partially verified** — a managed tab is created by a popup; open/switch/close from the strip is not covered yet |
| BR-03 popup management | **Verified** for `window.open` → managed tab sharing the opener session, single native window |
| BR-04 nested popups | Not verified |
| BR-05 / BR-06 OAuth and SSO | Not verified — no identity provider is available on this host |
| BR-07 manual CAPTCHA continuation | Not verified |
| BR-08 session persistence | Not verified end to end (unit-tested only) |
| BR-09 / BR-10 history and tab restoration | Back/forward exercised; restoration across restart not verified |
| BR-11 project isolation | Not verified in the application |
| BR-12 AI agent browser control | Not verified — no scripted `browser.*` tool call was driven through the real app |
| BR-13 Playwright integration | Unchanged; existing suites still pass |
| BR-14 cancellation | Not verified |
| BR-15 upload/download | Not verified |
| BR-16 permissions | Unit-level only |
| BR-17 navigation security | Unit-level only |
| BR-18 prompt injection | Not verified |
| BR-19 resource cleanup | Not measured |
| BR-20 packaged browser | **Blocked** — no packaged build on this host (`dist/win-unpacked/resources/openbots-cli.exe` absent) |
| BR-21 Windows and macOS | Windows dev application only; **macOS blocked**, no host |
| BR-22 external browser integration | Not verified |
| BR-23 automation evidence | Evidence tree added for the scenarios above |
| BR-24 performance | Not measured |
| BR-25 workflow recording | Not evaluated |

## 4. Previously reported issues (§28), revalidated

| Reported | Current state |
|---|---|
| Harness does not exercise the application browser | **Addressed for the covered scenarios** — the new suite drives the shipped pane, panel and IPC |
| Six packaged browser tests fail for missing CLI resources | **Still true** — packaged artefacts are absent here, so AT-48 remains blocked |
| Tab and pane integration unverified | **Partly closed** — pane open, navigation, back/reload and popup adoption are now covered |
| Real OAuth/SSO verification incomplete | **Still true** |
| Nested auth popup communication incomplete | **Still true** |
| Manual CAPTCHA continuation unverified | **Still true** |
| Agent-driven tab control unverified | **Still true** |
| Cancellation and restart recovery incomplete | **Still true** |
| Project isolation tests incomplete | **Still true** |
| TLS security tests incomplete | **Still true** |
| Prompt injection tests incomplete | **Still true** |
| Resource leak tests incomplete | **Still true** |
| Stress testing not executed | **Still true** — 0 of 420 iterations |
| macOS verification incomplete | **Blocked**, no host |

## 5. What was not executed

- The stress programme (§27): 0 of 420 iterations. No controlled site loop, popup churn or crash-recovery repetition
  was written.
- BT-02, BT-03, BT-04, BT-08…BT-50 except the four scenarios above, including every authentication, CAPTCHA, upload/
  download, permission, TLS, injection, cancellation and replay scenario.
- Packaged application runs (AT-48) and every macOS scenario (AT-49).
- Live identity providers, enterprise applications and any paid or corporate endpoint. No such endpoint was contacted.
- Browser performance and resource measurements (§24); no before/after numbers exist, so no improvement is claimed.
- The existing `e2e/browser` harness suite was not re-run in this package; its last recorded run is WP-R05's.

## 6. Follow-up, in order of value

1. Drive a scripted `browser.*` tool call through the real application (fixture provider → tool → pane) to cover BR-12
   and BT-25…BT-28; that is the same harness with `provider.setScript`.
2. Add tab strip open/switch/close and nested popups to the new suite (BT-02…BT-04, BT-08, BT-09).
3. Add the controlled-site stress loop (§27) and measure renderer counts and memory across it.
4. Only then attempt packaged and macOS runs, which need artefacts this host cannot produce.
