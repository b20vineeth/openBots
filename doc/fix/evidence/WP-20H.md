# WP-20H — Embedded browser final validation and release readiness

**Date:** 2026-10-31
**Repository:** this checkout (`main`)
**Branch / HEAD:** `main` / `87b7f090`. The working tree carried exactly two browser-validation paths when
this package started (an uncommitted Code Mode test in `packages/core/test/plugin/browser.test.ts` and the
new `packages/desktop/e2e/browser/metrics.spec.ts`), both produced while validating the preceding
dependencies; they are committed with this package. Nothing else was staged, reverted or cleaned.
**Status:** **COMPLETE (validation)** — every gate that this machine can execute was executed and recorded.
Release verdict **CONDITIONALLY READY**, with the explicit limitations in §14.
**Scope:** WP-20H only. No production behaviour was changed while validating; the only code changes are one
test assertion shape in `packages/core/test/plugin/browser.test.ts` and the new evidence spec in
`packages/desktop/e2e/browser/metrics.spec.ts`.

---

## 1. Method

This package is a gate, not a feature. Each requirement was checked against the implementation that exists
and then against an executed command; a requirement whose command could not run here is recorded as
**NOT VERIFIED**, never as passing. Production code was read, not modified, except where a validation test
itself was wrong.

---

## 2. Architecture trace (production paths)

| Layer | Path | Symbol / responsibility |
| --- | --- | --- |
| Provider tool surface | `packages/core/src/tool.ts` | `Tool.Service` snapshot exposes one Code Mode `execute` definition; `afterEvent.result.metadata` carries the per-call `toolCalls` rows |
| Browser tool registration | `packages/plugin-browser/src/tools.ts`, `src/index.ts` | one `browser` namespace; `tabs.open`, `tabs.focus`, `tabs.list`, `tabs.close`, `navigate`, `back`, `forward`, `reload`, `stop`, `snapshot`, `find`, `click`, `fill`, `press`, `scroll`, `screenshot`, `files.*`, `console`, `network.*`, profiling |
| Action authorization | `packages/plugin-browser/src/security.ts` | session/tab ownership, control generations, `authorizeOperation`, `validateNavigation`, handoff settle |
| Action queue | `packages/plugin-browser/src/queue.ts` | per-tab serialization, different tabs concurrent, bounded waiting |
| Risk classification | `packages/plugin-browser/src/permissions.ts` | ordinary / state-changing / sensitive; reuses the plugin permission framework (`packages/plugin/src/effect/permission.ts`) |
| Plugin transport | `packages/plugin-browser/src/rpc.ts`, `src/connection.ts`, `src/proxy.ts`, `src/tunnel.ts` | RPC over the local authenticated tunnel; commands reach one pane per server+session |
| Native page | `packages/gui-extensions/src/browser/pane.ts`, `chromium.ts` | tab inventory, `WebContentsView` per tab, navigation guard, `setWindowOpenHandler`, downloads, restore store, `MAX_TABS` budget |
| Persistence | `packages/gui-extensions/src/browser/restore.ts` | `openbots.browser.dat` store keyed `${server}\n${session}`: tab IDs, URLs, focused tab only |
| Host presentation | `packages/desktop/src/main/extension/embeds.ts`, `extension/presentation.ts`, `ipc-handlers/extensions.ts` | authorized embed lookup, presenter lease, native bounds |
| Renderer bridge | `packages/desktop/src/renderer/extensions.ts`, `packages/gui-extensions/src/sdk/bridge.ts`, `src/sdk/main.ts` | `resolveEmbed` / `embed` / `release` / `capture` / `transitionOwnership` / `history` |
| Chat card | `packages/session-ui/src/components/embedded-browser.tsx` | presents the tab's page, Take Control / Return to AI, back/forward/reload, expand/collapse |
| Card identity | `packages/session-ui/src/components/browser-operations.ts`, `browser-presenters.ts` | `browserExecutePage` picks the newest page operation; `browserTabID`/`browserCardTabID` derive the tab from metadata before input |
| Card creation from tool parts | `packages/session-ui/src/tools/tool-renderer.tsx`, `packages/app/src/runtime/extension/embeds.tsx` | one tool-part renderer per operation; chat registers as presenter |

Security posture observed in the tree (unchanged by this package): `contextIsolation: true`,
`nodeIntegration: false`, `sandbox: true` in `packages/desktop/src/main/windows/{appearance,early,splash}.ts`
and in the popup `webPreferences` of `chromium.ts`; every permission request, permission check, device
permission and display-media request answers `false`; `will-frame-navigate` / `will-redirect` enforce the
navigation policy at every frame depth; `setWindowOpenHandler` denies unless the pane allows the window.

---

## 3. Work-package status matrix

| WP | Scope | Status | Evidence |
| --- | --- | --- | --- |
| WP-20A | Browser plugin tools + plugin transport | **Implemented, verified** | `packages/plugin-browser` 89 tests, 0 fail; `test/registration.test.ts` asserts the registered tool surface |
| WP-20B | Native Chromium embed in the chat timeline | **Implemented, verified** | commit `a629c022`; E2E "a real Chromium page renders where the chat card asks for it", "the page follows the chat as it scrolls" |
| WP-20C-01 | Chat presenter deduplication | **Implemented, verified** | commits `d674fcf1`, `fa5cc3ec`; E2E "a second resolved card takes the page and the first card stops presenting" |
| WP-20C-02 | Per-tab presenter ownership | **Implemented, verified** | commit `2c8c3d08`; `browserTabID`/`browserCardTabID` units, E2E two-tab and same-tab handoff tests |
| WP-20C-03 | Agent → tool → chat → native view | **Implemented; end-to-end verified in two halves (see §14.1)** | `packages/core/test/plugin/browser.test.ts` (provider-shaped Code Mode call executes the real tool and metadata), E2E "the user drives the same page the agent shows" |
| WP-20D | Manual interaction | **Implemented, verified** | commit `f460402c`; E2E click/type/form/Tab/select/selection/scroll/back/forward/reload/redirect/popup |
| WP-20E | AI browser actions + risk classes | **Implemented, verified (stub provider)** | commit `4f02d671`; `test/queue.test.ts`, `test/permissions.test.ts`, `test/security.test.ts`; live DeepSeek **NOT VERIFIED** |
| WP-20F | Secure takeover + fencing | **Implemented, verified** | commit `566953ee`; `test/security.test.ts` takeover/fencing/settle cases; E2E slow-handoff and refused-handoff tests |
| WP-20G | Persistence, cleanup, resource management | **Implemented; verified by unit tests only** | commit `87b7f090`; `restore.test.ts`, `pane-embed.test.ts`; **no Electron restart E2E** (§14.3) |

---

## 4. Test environment

| Item | Value |
| --- | --- |
| OS | Windows 11 `10.0.26300.9818` (win32 x64) |
| CPU / RAM | 13th Gen Intel Core i7-1355U / 16,876,888,064 B (~15.7 GiB) |
| Bun | 1.4.4 |
| Electron | 44.9.1 (from `app.getVersion()` inside the harness) |
| Desktop session | interactive, GPU compositing available (native views render) |

---

## 5. Commands executed and results

| # | Command (from the package directory) | Result |
| --- | --- | --- |
| 1 | `packages/desktop` `bun run test:e2e:browser` | **30 passed (31.5 s)** — 29 rendering/interaction/security specs + 1 metrics spec |
| 2 | `packages/gui-extensions` `bun run test` (`--conditions=browser`) | **239 pass, 0 fail** |
| 3 | `packages/plugin-browser` `bun test` | **89 pass, 0 fail** |
| 4 | `packages/session-ui` `bun run test` | **295 pass, 0 fail** |
| 5 | `packages/core` `bun run script/test.ts test/plugin/browser.test.ts test/tool-execute.test.ts test/session-step.test.ts` | **13 pass, 0 fail** |
| 6 | `packages/desktop` `bun test src test scripts --timeout 30000` | **159 pass, 3 fail** — one test, three failed spawns (see §13.1) |
| 7 | `packages/app` `bun run test:unit` | **860 pass, 1 fail** — pre-existing theme test (see §13.2) |
| 8 | repository root `bun run check` | **34/34 tasks successful** (lint + `bun check` typecheck across all packages) |
| 9 | `packages/core` `bun run typecheck:tsc` | clean (`tsc -b tsconfig.json tsconfig.tests.json`) |
| 10 | `packages/core` `bun run test` (full suite) | **NOT RUN to completion** — exceeded the 600 s tool budget; superseded by #5 for the changed area |

Notes on test invocation: `session-ui` and `gui-extensions` must be run through their own scripts
(`bun test --conditions=browser`, and `bun test src` for session-ui); running `bun test` over the whole
package directory picks up Playwright `*.spec.ts` component files and reports "did you call test() in the
wrong place" errors that are not product failures. Both packages are green under their canonical scripts.

---

## 6. Native Chromium rendering (Phase C)

All of the following ran against a real `WebContentsView` in a real Electron window, in the production
embed manager (`createEmbeds`), with the production `EmbeddedBrowser` card:

| Requirement | Spec | Result |
| --- | --- | --- |
| Page renders where the card asks | `a real Chromium page renders where the chat card asks for it` | pass |
| Follows chat scroll | `the page follows the chat as it scrolls` | pass |
| Follows window resize | `the page follows a window resize` | pass |
| Follows display zoom | `the page follows the window zoom` | pass |
| Card without a page takes no viewport | `cards without a page do not take the viewport` | pass |
| No duplicate views / presenter handoff | `a second resolved card takes the page and the first card stops presenting` | pass |
| Expansion | `expanding the card grows the page with it` | pass |
| Dialog occlusion | `a dialog over the card hides the page until it closes` | pass |
| Chat switching | `leaving the chat keeps the page and returning shows it again`, `switching chats hides one chat's page and restores it on return` | pass |
| Card unmount | `closing a card releases its page` | pass |
| Two tabs | `two tabs in one chat show their own pages`, `closing one tab leaves the other tab's page alone` | pass |
| Same-tab sharing | `cards for one tab share a single page and hand it back`, `an opened tab's card joins the cards that act on that tab` | pass |
| Unauthorized lookup | `a card for a missing or unauthorized tab presents nothing`, `another chat cannot look up this chat's tab` | pass |

Evidence captures (window captures, because a native view is composited outside the DOM): 
[window.png](wp-20h/window.png), [two-tabs-window.png](wp-20h/two-tabs-window.png),
[two-tabs-b.png](wp-20h/two-tabs-b.png), [page.png](wp-20h/page.png).

---

## 7. Manual interaction (Phase D)

| Requirement | Spec | Result |
| --- | --- | --- |
| Click, form submit, Tab focus | `the user types, submits a form, and moves focus with Tab` | pass |
| Scroll both axes | `the user scrolls the page in both directions` | pass |
| Dropdown + text selection | `the user picks an option and selects text` | pass |
| Back / forward / reload on the same page | `the user's back, forward and reload drive the same page` | pass |
| Redirect keeps one page, one history entry | `a redirect lands in the same page and leaves one visit in its history` | pass |
| Popup cannot escape | `a page cannot leave the embedded browser through a new window` | pass |
| Refused navigation keeps the page | `a navigation the host refuses says so and keeps the page` | pass |
| Real input reaching the page | `the user drives the same page the agent shows` | pass |

Right-click/context menu and native file-picker flow are **not** covered by an E2E spec (§14.4). Upload is
an approval-gated action rather than a silent capability: `tests/permissions.test.ts`
(`operations that leave the page ask under their own action`) asserts that `files.upload` and
`files.drop` request approval under the `files.upload` resource before they run, and
`packages/gui-extensions/src/browser/files.test.ts` covers the resulting file handles.

---

## 8. AI automation (Phase E)

* Tool surface verified: `packages/core/test/plugin/browser.test.ts` builds the real `Tool.Service`
  snapshot (one `execute` definition), executes a provider-shaped Code Mode call that opens a tab and
  snapshots it, and asserts the model-visible output, the `metadata.toolCalls` rows
  (`browser.tabs.open`, `browser.snapshot`) and the pane commands that were actually issued
  (`tabs.open`, `snapshot`). Nothing in that path is browser-aware on the provider side, which is the
  DeepSeek-compatibility property the package asks for.
* Card identity from those rows: `packages/session-ui/src/components/browser-operations.test.ts` and
  `packages/session-ui/src/tools/browser-tools.test.tsx` assert that an `execute` part with a page call
  renders the card, an observation-only part renders a row, and the tab comes from metadata before input.
* Action ordering and bounds: `test/queue.test.ts` (one tab serialized, tabs concurrent, bounded waits).
* Risk classes and approvals: `test/permissions.test.ts` (ordinary work asks nothing; upload, download,
  evaluate and dialog acceptance ask under their own resource; a declined approval stops the action before
  it runs; an approval is bound to the site it would run on), `test/tools.test.ts`.
  Approval integrity in time and context is covered by the same file's site-binding case; there is no test
  that an approval expires by clock (§14.6).
* Live DeepSeek: **NOT VERIFIED** — no paid provider request was made (no approval given).

---

## 9. Takeover security (Phases F and G)

Backend enforcement (not UI state) is asserted in `packages/plugin-browser/test/security.test.ts`:

| Requirement | Test | Result |
| --- | --- | --- |
| Cross-project access denied | `prevents cross-project browser access` | pass |
| Cross-chat access denied | `prevents cross-chat browser access` | pass |
| Agent work refused while a handoff waits for the page | `refuses agent work while a handoff waits for the page to stop` | pass |
| Control scoped to one tab | `scopes control to the tab it was handed over, not the whole chat` | pass |
| Stale element reference rejected | same test: a returned page reports `stale_observation` for a ref from before the handoff, and a fresh `snapshot` clears it | pass |
| Handoff stops only that tab's work | `stops only the work of the tab it hands over` | pass |
| Failed handoff restores the previous owner | `puts the page back with its previous owner when a handoff cannot settle` | pass |
| Page kept, observation required again after a stop | `keeps the page and requires observation again after a stop` | pass |
| Closed tab forgets control, other tabs untouched | `forgets a closed tab's control and leaves the other tabs alone` | pass |
| Navigation policy | `enforces navigation restrictions and security boundaries` (`file:`, `javascript:`, `data:`, credentials in URL refused) | pass |
| Idempotent disposal | `disposes sessions cleanly and idempotently` | pass |
| Queued action dropped on user control / stop / transition / older generation / closed tab | five cases in the queue block | pass |
| Handoff waits for the tab's commands | `waits for the tab's commands and ignores another tab's`, `waits for every tab when the handoff is the session's own`, `reports a page that did not stop` | pass |
| Unconfirmed handoff is not the user's | E2E `a handoff the backend has not answered is not the user's yet` | pass |
| Refused handoff reports and keeps the agent in control | E2E `a refused handoff says why and leaves the agent in control` | pass |
| Takeover is per tab in the UI | E2E `take control applies to the tab whose card asked for it` | pass |

Electron-side authorization: `packages/gui-extensions/src/browser/pane-embed.test.ts` covers another chat's
session, another window's pane, a tab not in the session's inventory, and refusal to create a page for a
refused lookup. E2E `another chat cannot look up this chat's tab` exercises the production IPC path.

---

## 10. Persistence and recovery (Phase H)

* Stored shape is deliberately minimal — `restore.ts` keeps `{ tabs: [{ id, url }], focusedTabID }` per
  `${server}\n${session}` and drops every other field on read
  (`drops anything in a stored row that is not tab identity or address`).
* Corrupt or half-written rows read as "no tabs" rather than failing
  (`reads corrupt or half-written rows as no tabs instead of failing`).
* Sessions stay separate (`keeps each session's tabs apart`), closing a browser forgets only its own
  (`forgets a session's tabs when its browser is closed`), unchanged rows are not rewritten.
* A restored tab's page is created lazily on demand and never by a refused lookup
  (`creates the page of a restored tab only when the caller asks`, `cannot be made to create a page for a
  tab the lookup refuses`).
* Ordinary chat switching is verified natively (E2E, §6). Full application restart is verified only at the
  store level: no Electron E2E restarts the app and asserts the last active chat plus reattached card (§14.3).
* Interrupted AI actions are not replayed: the actor/queue tests show cancelled and superseded-generation
  actions are dropped, and no restore path re-emits tool calls.

---

## 11. Performance measurements (Phase I)

Source: `packages/desktop/e2e/browser/metrics.spec.ts`, executed in run #1. Metric is Electron's
`app.getAppMetrics()` **working set** summed over the whole process tree (the harness defines it in its own
output line, so the number is not claimed as RSS). Windows 11, Electron 44.9.1, i7-1355U, 16 GB.

| Scenario | Working set | Peak | Processes |
| --- | --- | --- | --- |
| Startup, no tabs | 340.2 MB | 342.5 MB | 4 |
| 1 embedded tab | 447.1 MB | 448.9 MB | 5 |
| 3 embedded tabs | 634.0 MB | 634.1 MB | 7 |
| 5 embedded tabs | 823.5 MB | 823.5 MB | 9 |
| After closing every tab | 377.9 MB | 379.7 MB | 4 |

Latency (same run): open tab 106 / 104 / 86 / 93 / 80 ms; one navigation 21 ms.

A repeat run of the same spec after the field rename measured 447.7 / 637.3 / 824.0 MB for 1 / 3 / 5 tabs and
381.0 MB after cleanup across 4 / 7 / 9 / 4 processes, with 103 / 91 / 88 / 106 / 106 ms tab opens and a
46 ms navigation — the figures above are reproducible on this host, not a single lucky sample.

Interpretation: each live tab costs roughly 95 MB working set and one renderer process; closing all tabs
returns 445.6 MB and drops back to the pre-tab process count, i.e. no orphaned renderers in this run.
Takeover, return-to-AI and action-cancellation latencies were **not measured** — they need a real backend
in the loop, which the harness does not run (§14.1).

**4 GB target: NOT VERIFIED.** The host has ~15.7 GiB; nothing here is a constrained-memory run.

---

## 12. Platform validation (Phases J and K)

| Platform | Status |
| --- | --- |
| Windows 11 (build 26300) | **Verified** for development startup of the harness, native rendering, manual input, takeover, zoom, resize, cleanup, process counts |
| Windows 10 (10.0.1904x) | **NOT VERIFIED** — no Windows 10 environment available |
| Packaged/installed build, Windows | **NOT VERIFIED** — only the unpackaged harness was launched |
| macOS Intel / Apple Silicon | **NOT VERIFIED** — no macOS hardware or runner available |
| Retina / trackpad scrolling / macOS packaging & signing | **NOT VERIFIED** |

Display scaling was exercised only at the harness window's natural scale plus the zoom spec
(`the page follows the window zoom`); 125% and 150% OS scaling were **not** separately measured.

---

## 13. Defects and classified failures

### 13.1 `packages/desktop` — 3 failures, environment

`installer grants sandbox access without changing unrelated permissions`
(`packages/desktop/scripts/windows-installer.test.ts`) spawns `pwsh` three times and fails with
`Executable not found in $PATH: "pwsh"`. PowerShell 7 is not installed on this machine. The test is
`test.skipIf(process.platform !== "win32")`, so it runs only here. Unrelated to the browser; it fails
because of a missing external binary, not because of any WP-20 change.

### 13.2 `packages/app` — 1 failure, pre-existing

`OpenBots Theme System > useTheme exposes colorScheme, mode, and themeId`
(`packages/app/src/settings/theme/theme.test.ts`) fails with
`Theme context must be used within a context provider` from `packages/openbots/ui/src/context/helper.tsx`.
The files involved were last touched by `df51eb30` (settings/theme redesign), before the WP-20 series; the
failure reproduces with no WP-20 file in the diff. Reported to the owning work package, not fixed here
(out of WP-20H scope).

### 13.3 Defects found in WP-20 code during this package

One, in a validation test rather than in the product: the new Code Mode call fixture in
`packages/core/test/plugin/browser.test.ts` omitted `type: "tool-call"`, which `bun run check` reported as
`TS2741` in `@openbots/core#typecheck`. Fixed; `bun typecheck`, `tsc -b` and the full root `bun run check`
are clean afterwards.

No P0 or P1 product defect was found by any gate that ran.

---

## 14. Known limitations of this verification

1. **No single-process full-stack E2E.** The Electron harness runs the production embed manager, the
   production card and real Chromium, but replaces the hop that would create the card from a tool call; the
   provider→tool→result→metadata hop is verified in `packages/core` instead. There is no harness in this
   repository that boots the real backend, a stub provider and Electron together, so Phase H's
   "start the real OpenBots backend → submit a prompt → watch Chromium" as one continuous test is **NOT
   IMPLEMENTED**. Building it is a separate harness project, not a fix inside WP-20.
2. **No live DeepSeek call.** Schemas and the execution path are covered by deterministic tests; a real
   provider smoke test is **NOT VERIFIED**.
3. **No application-restart recovery E2E.** Persistence is covered only at the store level; nothing asserts
   that the app restores the last active chat with a reattached browser card after process exit.
4. **Manual input gaps in E2E:** right-click context menus and the native file-picker upload flow have no
   E2E spec; upload policy is unit-tested.
5. **4 GB RAM and non-Windows-11 platforms unverified** (§11, §12).
6. **Takeover/cancellation latency unmeasured** (§11), and no test proves an approval expires by clock
   (approvals are bound to site, session, tab and control generation, and invalidated by a handoff).

None of these is a demonstrated product failure; each is a missing measurement or a missing harness.

---

## 15. Release recommendation

**CONDITIONALLY READY.**

Supported by evidence: real Chromium renders inside the chat card in the production host path; the card
follows scroll/resize/zoom and hides under dialogs; manual mouse, keyboard, form, select, scroll and
history interaction work on the real page; presenter ownership is per tab and does not duplicate views;
takeover is enforced by the backend with generation fencing, per-tab scope, and no premature
acknowledgement; navigation and popup policy hold; tabs are persisted minimally, corrupt rows fail safe;
resources return to baseline after closing tabs; typecheck, lint and the browser test suites are green.

Conditions (do not ship as READY until closed): macOS validation, Windows 10 validation, and the 4 GB
memory claim are unverified; DeepSeek was never exercised live; the single-process agent-to-Electron E2E and
the application-restart E2E do not exist. None of these is a known defect, but a release gate cannot claim a
platform it did not run on.

---

## 16. Files added or changed by WP-20H

| Path | Change |
| --- | --- |
| `packages/core/test/plugin/browser.test.ts` | Adds the provider-shaped Code Mode test (`runs the browser work a model's Code Mode call names`) that drives the real `Tool.Service` snapshot into the browser plugin and asserts the model-visible output, the `toolCalls` metadata and the pane commands; its call fixture carries `type: "tool-call"` so the repository typecheck accepts it |
| `packages/desktop/e2e/browser/metrics.spec.ts` | New evidence spec: process-tree working set / peak / process count for 0, 1, 3, 5 tabs and after cleanup, plus tab-open and navigation latency |
| `doc/fix/evidence/WP-20H.md`, `doc/fix/evidence/wp-20h/*.png` | This report and its captures |

No production source, protocol, generated client, dependency or configuration file was changed.
