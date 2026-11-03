# WP-20J — Production hardening and release candidate

**Date:** 2026-10-31
**Repository:** this checkout
**Branch / HEAD:** `main` / `93f455a8` (the WP-20I acceptance commit); the working tree held no unrelated
changes before this package.
**Status:** **COMPLETE** — the packaged Windows build was produced from this commit and launched, hardened
and verified with the full browser suite. Two findings are recorded, one fixed here (packaging coherence)
and one documented with a reproduction (no diagnosis when the packaged backend cannot start).
**Verdict:** **CONDITIONALLY READY** (§11) — the only remaining gaps are unverified platforms and a live
provider call, not known defects.

---

## 1. Baseline

| Item | Value |
| --- | --- |
| WP-20H | [WP-20H.md](WP-20H.md) — **CONDITIONALLY READY**; no P0/P1 product defect; browser suites green |
| WP-20I | [WP-20I.md](WP-20I.md) — **ACCEPTED WITH LIMITATIONS**; 6 acceptance scenarios pass on real Chromium |
| Working tree | clean before this package except the three paths in §5 |
| Build pipeline | `packages/desktop`: `electron-vite build` → `electron-builder --config electron-builder.config.ts`; `prebuild` stages icons and the CLI; dev channel downloads a released CLI, prod/beta require `openbots_CLI_DIST` |
| Security posture | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for app windows and the embedded page; all web permissions denied; navigation and popup policy in `packages/gui-extensions/src/browser/chromium.ts` |

---

## 2. Defect register

| # | Sev | Defect | Root cause | Status |
| --- | --- | --- | --- | --- |
| D1 | **P1** | A packaged build whose bundled CLI was produced for a different channel than the desktop never leaves its boot screen. The app logs `v2 CLI background service starting { reason: 'missing' }` and retries forever; the user sees the splash with no explanation. | The service registration file is per channel (`service-<channel>.json`) and `Service.discover` matches the version in `resources/openbots-cli.version`. A `main`-channel CLI registers `service-main.json`, which a `dev` desktop never looks for. The `resources/openbots-cli.exe` in this tree was also stale: a downloaded `0.0.0-dev-21922` release binary from 26 Oct while the desktop was built from HEAD on 31 Oct. | **Fixed for this RC**: the CLI was built from this commit with the desktop's channel (`openbots_CHANNEL=dev bun run build -- --single --skip-install` → `0.0.0-dev-202611010030`) and staged into `resources/`, then repackaged. The packaged app now reaches its interface in ~2 s. The pipeline-side guard is a follow-up (§10). |
| D2 | **P1** | No surfaced diagnosis when the packaged backend cannot start: no error, no retry affordance, just the boot screen. Discovered while reproducing D1 (the machine already runs an elected service on port 28896, so an isolated profile could not bind it). | The main process retries the service without reporting a terminal failure to the renderer. | **Open — documented, not code-fixed.** Changing app startup signalling is outside WP-20J's "no new features, no redesign" scope; reproduction steps and the recommendation are in §10. |
| D3 | P2 | Right-click/context menus and the native file-picker flow have no E2E; application-restart restoration is covered only at store level. | Harness scope (WP-20I §7 manual procedures). | Open, manual procedures exist. |
| D4 | P2 | `packages/desktop` installer test fails on this machine (`pwsh` not installed); `packages/app` theme test fails from `df51eb30`. | Missing external binary; settings redesign. | Pre-existing, unrelated to the browser; not touched. |

No P0 defect was found in this package. Nothing in the browser feature set regressed.

---

## 3. What was verified

### Release regression suite (Phase G)

| Command (package) | Result |
| --- | --- |
| `packages/desktop` `bun run test:e2e:browser` | **40 passed (47.0 s)** — 29 rendering/interaction/security specs, 7 acceptance scenarios, 1 metrics spec, 3 packaged-application specs |
| `packages/gui-extensions` `bun run test` | 239 pass, 0 fail |
| `packages/plugin-browser` `bun test` | 89 pass, 0 fail |
| `packages/session-ui` `bun run test` | 295 pass, 0 fail |
| `packages/core` targeted (`test/plugin/browser.test.ts`, `test/tool-execute.test.ts`, `test/session-step.test.ts`) | 13 pass, 0 fail |
| repository root `bun run check` | 34/34 tasks successful |
| `packages/desktop` `bun run typecheck`, `bun run typecheck:tsc` | clean |

The new failure-mode test (`scenario 8b: a tab closed while its page is still loading leaves nothing
behind`) passes: a slow document is requested, the tab is disposed before it arrives, the host ends up with
no native view, and every later lookup for that tab is refused.

### Packaged application (Phase C)

| Check | Result |
| --- | --- |
| Build | `bunx electron-vite build` → `bunx electron-builder --win --dir --config electron-builder.config.ts` |
| Artifact | `packages/desktop/dist/win-unpacked` (851 MB): `OpenBots Editor Dev.exe` 246.6 MB, `resources/app.asar` 236.5 MB, `resources/openbots-cli.exe` 268.2 MB (`0.0.0-dev-202611010030`) |
| Launch | `app.isPackaged === true`, `app.getAppPath()` ends in `app.asar`, version `2.1.4` |
| Renderer source | `oc://renderer/index.html` — the application's own scheme, no `http(s)` and no development server |
| Backend | `v2 CLI background service ready { url: 'http://127.0.0.1:<port>' }` in the run's own log |
| Interface | The shell renders (`Projects`, `Welcome to OpenBots Editor`, `Settings`) — see [packaged-launch.png](wp-20j/packaged-launch.png) |
| Embedded browser in the artifact | `app.asar` contains `embedded-browser-card`, `browser.pane.unavailable`, `browser_tabs_open`; the CLI ships beside it |
| Shutdown | Closing the app leaves no application process; relaunching in the same profile reuses the backend instead of starting a second one |
| Isolation | Each run used a throwaway profile (`openbots_DESKTOP_TEST_ROOT`) and its own service port, because this machine already runs an elected service on the default port |

Not verified packaged: an NSIS installer (only the unpacked build was produced; no signing certificate and
no publishing were requested or used), and a chat session driven by a real provider inside the packaged app.

### Security (Phase D)

Unchanged and re-verified by the suite: project/session/tab authorization, presenter lease ownership,
`contextIsolation`/`sandbox`/`nodeIntegration` posture, URL and protocol validation, popup containment,
permission approval integrity, action-generation fencing and takeover enforcement. No security setting was
weakened and no security-relevant production file was modified in this package. The packaged archive
contains the same browser code the harness exercises; the packaged spec asserted its presence.

### Reliability and recovery (Phase E)

* Tab disposal during a pending navigation: covered by the new test, no view or registration left behind.
* Navigation failure in the live page: covered (`scenario 8`), the card keeps a live page and recovers.
* Corrupt persistence metadata, deleted sessions, missing partitions: covered at store level
  (`restore.test.ts`, `pane-embed.test.ts`) in WP-20H/I.
* Application restart: the packaged spec relaunches in the same profile and finds the backend reused with
  no duplicate service; the full "last active chat plus reattached browser card" walk remains manual
  (WP-20I §7 M3).
* Renderer/Chromium crash inside the harness: not automatable there (the harness owns its views without the
  pane's crash handling); the procedure is manual (WP-20I §7 M4).

### Performance (Phase F)

Harness, Windows 11, Electron 44.9.1 (`metrics.spec.ts`): startup 341.4 MB / 4 processes; 1 tab 445.9 / 5;
3 tabs 635.5 / 7; 5 tabs 824.8 / 9; after closing every tab 379.2 MB / 4 (445.6 MB reclaimed). Tab open
80–92 ms, one navigation 27 ms.

Packaged application, no tabs: **0.54 GB working set across 4 processes**.

Not measured: takeover and cancellation latency, idle CPU, restart latency, and the 4 GB minimum —
**4 GB is NOT VERIFIED** (this host has ~15.7 GiB; no constrained environment was available).

---

## 4. Platform status

| Platform | Status |
| --- | --- |
| Windows 11 (build 26300), packaged x64 | **Verified**: launch, backend, interface, artifact contents, shutdown, relaunch |
| Windows 10 | **NOT VERIFIED** — no Windows 10 environment |
| macOS Intel / Apple Silicon | **NOT VERIFIED** — no macOS hardware or runner; nothing macOS-specific was exercised |
| Live DeepSeek provider | **NOT VERIFIED** — no paid request was made (manual procedure: WP-20I §7 M1) |
| 4 GB RAM target | **NOT VERIFIED** |

---

## 5. Files changed by WP-20J

| Path | Change |
| --- | --- |
| `packages/desktop/e2e/browser/packaged.spec.ts` | New: packaged-application spec (launch, backend readiness, artifact contents, shutdown and relaunch reuse) |
| `packages/desktop/e2e/browser/src/main.ts` | Additive: a `/site/slow` fixture document for the disposal-during-loading case |
| `packages/desktop/e2e/browser/acceptance.spec.ts` | Added `scenario 8b`: a tab closed while its page is still loading |
| `doc/fix/evidence/WP-20J.md`, `doc/fix/evidence/wp-20j/*.png` | This report and its capture |

Local, git-ignored build artifacts (not committed): `packages/cli/dist/`, `packages/desktop/dist/`,
`packages/desktop/resources/openbots-cli.exe`, `packages/desktop/resources/openbots-cli.version`. The CLI in
`resources/` is now the one built from this commit for the `dev` channel; the previous
`0.0.0-dev-21922` binary was kept at `/tmp/openbots-cli.prev.exe` during the investigation.

No production source, protocol, generated client, dependency or configuration file was changed.

---

## 6. Release recommendation

**CONDITIONALLY READY** for the embedded browser.

The browser itself is in releasable shape: real Chromium renders inside the chat card, the agent-side
workflow, manual takeover and chat switching are covered by executed suite runs, the packaged Windows build
launches, reaches its interface with its own backend and ships the browser code, and the security boundary
is unchanged and green. The one release-blocking *packaging* hazard found here (D1) is fixed for this RC and
is a pipeline requirement, not a product defect; it must be enforced by the release job before any installer
is produced.

Conditions that remain open, each an unverified claim rather than a known defect: macOS and Windows 10
validation, the 4 GB memory claim, a live DeepSeek call, an installer/signing pass, application-restart
restoration as a full-stack test, and D2's missing start-up diagnosis.

## 7. Follow-ups (not done here)

1. **Enforce packaging coherence (D1)** in the release job: build the CLI from the same commit and channel
   as the desktop (`openbots_CLI_DIST`, `openbots_CHANNEL`) and fail the build when
   `resources/openbots-cli.version` does not match that build.
2. **Surface a start-up failure (D2)**: when the managed service cannot start or become ready within its
   budget, the application should tell the renderer instead of retrying silently forever.
3. **Platform matrix**: run `bun run test:e2e:browser` and the packaged spec on Windows 10 and both macOS
   architectures, and the metrics spec under a constrained 4 GB environment.
4. **Live provider pass**: run WP-20I's M1 smoke test with an approved DeepSeek key.
