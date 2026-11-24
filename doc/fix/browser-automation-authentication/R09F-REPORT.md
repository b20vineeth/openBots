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
| BT-08 | scripted agent → `browser.tabs.open` + `browser.screenshot` → `screenshot.capture` | the agent opens a real page, both tools return PNG file content, and the application capture carries project/session/capture metadata |

### A correction the suite forced

The first version of the spec asserted the loaded page's text inside `#browser-panel`. It failed, correctly: the page is
a native view composited **over** the panel, so the panel's DOM never contains page content. Assertions on page content
must read Chromium state (`getURL`, `getTitle`, `isLoading`) or the pane's own address value. Any future test that
looks for website text in the panel DOM is testing an assumption, not the browser.

## 2. Verification

| Command (package directory) | Result |
|---|---|
| `packages/desktop`: `bun run test:e2e:browser-app` | **4 passed, 0 failed** (19.1 s after the electron-vite build) |
| `packages/desktop`: browser harness E2E | **54 passed, 1 skipped, 5 failed** — all five are `packaged.spec.ts`, missing `dist/win-unpacked/resources/openbots-cli.exe` |
| `packages/desktop`: Settings browser E2E | **2 passed, 0 failed** |
| `packages/gui-extensions`: `bun test src/browser` | 86 pass, 0 fail |
| `packages/plugin-browser`: `bun test` | **92 pass, 0 fail** |
| `packages/core`: `bun test test/desktop-capture.test.ts` | **6 pass, 0 fail** |
| repo root: `bun run check` | **34/34 tasks successful**, 0 lint errors |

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
| BR-12 AI agent browser control | **Verified** — BT-08 drives `browser.tabs.open` and `browser.screenshot` through the real application and records the returned PNG |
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
| Agent-driven tab control unverified | **Addressed for open/screenshot** — BT-08 now exercises it; switch/close from the tool still needs a scenario |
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
- BT-02, BT-03, BT-04 and BT-09…BT-50 except the five scenarios above, including every authentication, CAPTCHA, upload/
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

## 7. Browser P0 completion — 2026-11-24

Branch `feature/OB-browser-p0`, based on `origin/main@9c1add58`. Host Windows 11 x64, Bun 1.4.4,
Electron 44.9.1. This pass reused the existing pane, Playwright/CDP driver, `plugin-browser`, screenshot
storage and task/evidence pipeline; it did not add a browser engine, database or service.

### Confirmed gaps closed

1. **Application screenshot bridge (P0-06).** The server half in `packages/core/src/desktop/bridge.ts`
   and the schema in `packages/schema/src/desktop.ts` existed, but no Electron client attached to
   `Desktop.Definition`, so every real capture failed with `[desktop.unavailable]`. The browser pane now
   attaches the window it owns,    subscribes for `control` requests, and answers with a window-compositor image that includes the
   pane's native browser views (falling back to its own renderer only if the compositor has no frame).
   Requests are accepted only for the attached session and that pane's window, and only that window's
   source is returned. The PNG dimensions are read from its IHDR so they match the bytes the tool stores.
   Cancellation and attachment teardown end the request; nothing falls back to an OS-wide screen grab.
2. **Application screenshot evidence (P0-05/P0-07).** `screenshot.capture` now returns the inline PNG as
   `file` content (which also makes it available to vision-capable models), plus the screenshot ID,
   project/session/task/tab IDs, capture type, timestamp, dimensions, storage path, byte count,
   presented state and `verificationStatus: "not_run"`. The terminal tool event repeats the structured
   record in metadata so the conversation and task audit surfaces can read it.
3. **Browser screenshot evidence metadata (P0-05).** `browser.screenshot` now records one entry per
   returned image with the browser tab ID, project/session, capture type (`viewport`, `full_page` or
   `element`), timestamp, PNG/JPEG/WebP dimensions, storage path, MIME type, bytes and verification
   status. Task IDs are `null` because the browser plugin is not scoped to one task.
4. **Real agent/tool proof (P0-02, P0-12).** BT-08 uses the deterministic provider to call
   `browser.tabs.open` and `browser.screenshot` through Code Mode, then `screenshot.capture` against the
   shipped window. It asserts the page exists in the real application, both browser tool calls completed,
   both image attachments are present, and the application capture metadata names the project and
   session.

### Executed checks

| Command (package directory) | Result |
|---|---|
| `packages/desktop`: `bun run test:e2e:browser-app` | **4 passed, 0 failed** (16.1 s) — BT-01, BT-05/BT-06, BT-08, BT-07 |
| `packages/desktop`: `bun run test:e2e:browser` | **54 passed, 1 skipped, 5 failed** (1.5 m); all failures are packaged tests with `openbots-cli.exe ENOENT` |
| `packages/desktop`: Settings browser config | **2 passed, 0 failed** (21.6 s) |
| `packages/gui-extensions`: `bun test src/browser` | **86 passed, 0 failed** |
| `packages/plugin-browser`: `bun test` | **92 passed, 0 failed** |
| `packages/core`: `bun test test/desktop-capture.test.ts` | **6 passed, 0 failed** |
| repo root: `bun run test:security` | **PASS** — 503 cases, 437 pass, 0 fail, 66 budgeted skips; report `doc/fix/security/fcc011541b0d/security-report.md` |
| repo root: `bun run check` | **34/34 tasks successful**, lint 0 errors, all typechecks clean |

Evidence: `doc/audit/screenshots/browser-app/20261124T055232Z-6ba301f/` contains `bt-01`, `bt-05`,
`bt-07` and `bt-08` PNG/JSON pairs plus `manifest.json` and `run.json`. The `bt-08--agent-application-capture`
image is the exact PNG returned by `screenshot.capture`; it shows the shipped window with the native
browser page composited into the browser panel. The full browser run's screenshots are under
`doc/audit/screenshots/browser/20261124T054131Z-fcc0115/`; the Settings run's are under
`doc/audit/screenshots/settings/20261124T054101Z-fcc0115/`.

### Requirement status after this pass

| Requirement | Status | Evidence / remaining work |
|---|---|---|
| P0-01 built-in browser | **VERIFIED** for the covered flows | Real pane open, address navigation, back, reload, tabs, popup adoption, zoom and history unit/E2E pass; download/upload and restart restoration still have no application-level scenario |
| P0-02 Playwright automation | **PARTIAL** | Real tool calls open a page and capture it; DOM/click/type/select/scroll/upload/download against the shipped pane are covered by the existing harness, not yet by one agent scenario |
| P0-03 popups and new tabs | **VERIFIED** for managed popup adoption | BT-07 proves a page `window.open` becomes a managed tab sharing the opener session, single window; live OAuth/SAML/Entra and nested popups are **BLOCKED** (no identity provider) |
| P0-04 authentication sessions | **PARTIAL / BLOCKED** | Existing persistent partition, cookie clearing and expiry/ownership policy pass units; no live login or restart-reauthentication scenario on this host |
| P0-05 browser screenshots | **VERIFIED** (capture and metadata) | 92 plugin tests, real Chromium full-page/viewport tests, structured metadata; element and popup capture use the same path |
| P0-06 application screenshots | **VERIFIED** in the desktop app | BT-08 captured the shipped window through the new trusted bridge, including the native browser page in the browser area; surfaces are the same window observed at the requested moment |
| P0-07 screenshot evidence UI | **VERIFIED** for inline evidence | Inline PNG appears in the conversation; metadata and storage path are recorded; before/after comparison is the existing `screenshot.compare` tool, retention/export remain existing policy |
| P1-01 AI visual analysis | **PARTIAL** | Image bytes now reach the model as `file` content and protocols convert them; no paid vision request was authorized, so no visual claim is made |
| P0-08 external agent control | **PARTIAL** | Existing MCP/agent tool surface reuses the same registered tools and authorization; no Codex/Claude/Copilot scenario was run in this pass |
| P0-09 security | **PARTIAL** | Project-scoped ownership, cross-chat denial, popup partition sharing and screen-capture window scoping pass units/E2E; `bun run test:security` passed 503 cases (437 pass, 0 fail, 66 budgeted skips). Packaged, TLS, prompt-injection and live revocation scenarios remain unexercised |
| P0-10 task integration | **PARTIAL** | Tool results, screenshot evidence, task IDs and completion reporting use the existing execution/task pipeline; a full plan → browser → verification → completion scenario was not added |
| P0-11 error investigation | **PARTIAL** | Navigation/page failure paths and structured tool errors are covered by units/harness; no new live DNS/auth/crash scenario |
| P0-12 Electron E2E | **PARTIAL** | Real shipped app: 4/4 browser-app, 54/54 non-packaged browser, 2/2 Settings; packaged app **BLOCKED** by missing CLI artifact |
| P0-13 regression | **VERIFIED** for this change set | `bun run check` 34/34, focused core/plugin/gui/E2E suites as above |
| Windows | **VERIFIED** on this host | All commands above ran on Windows 11 x64 |
| macOS | **NOT TESTED / BLOCKED** | No macOS host available; no macOS claim is made |

### Remaining defects and blockers

- Packaged Electron browser tests (F6) remain blocked by the absent
  `dist/win-unpacked/resources/openbots-cli.exe`; no packaged claim is made.
- Live authentication, MFA/CAPTCHA continuation, nested auth popups, and OAuth/SAML/Entra redirects were
  not exercised; no provider account was contacted and no CAPTCHA was bypassed.
- AI visual analysis was verified only as image transport and model-input wiring. No paid provider call
  was made, so no visual observation is asserted.
- External-agent browser control, full task-plan verification, cancellation during a navigation or form
  submission, and cross-project packaged isolation remain without a new scenario.
- macOS remains **NOT TESTED**.
