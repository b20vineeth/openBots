# WP-20I — Final integration and real-world browser acceptance

**Date:** 2026-10-31
**Repository:** this checkout
**Branch / HEAD:** `main` / `aea97355` (the WP-20H validation commit). The working tree held no unrelated
changes before this package; the three paths listed in §12 are this package's own.
**Status:** **COMPLETE** — six real-world scenarios automated and executed against real Chromium, the
remaining scenarios specified as manual procedures with the reason each is not automated, and no new
product defect found. Verdict **ACCEPTED WITH LIMITATIONS** (§11).
**Scope:** WP-20I only. No production source, protocol, generated client, dependency or configuration was
changed; the changes are a validation harness, its fixture site, and this report.

---

## 1. WP-20H baseline

WP-20H ([WP-20H.md](WP-20H.md)) returned **CONDITIONALLY READY** with these conditions: macOS and Windows 10
never run; the 4 GB memory claim unverified; no live DeepSeek call; no single-process backend + Electron
test; no application-restart E2E; right-click and file-picker E2E missing; takeover latency unmeasured.
Its classified failures were the `pwsh`-dependent Windows installer test (environment) and the pre-existing
`theme.test.ts` failure (owned by the settings work package). It found no P0 or P1 product defect.

WP-20I exists because WP-20H proved the parts, not the workflow. Everything below was run again here; no
WP-20H result was assumed.

---

## 2. Gap matrix

| Requirement | Implementation evidence | Test evidence | Remaining |
| --- | --- | --- | --- |
| A user's request reaches a real browser tool | `packages/plugin-browser/src/tools.ts` (`browser` namespace), Code Mode catalog | `packages/core/test/plugin/browser.test.ts` — the real `Tool.Service` snapshot runs a model-shaped `execute` call and asserts the pane commands issued | A live model is not in the loop (§6) |
| The page appears inside the chat card | `packages/session-ui/src/components/embedded-browser.tsx`, `packages/desktop/src/main/extension/embeds.ts` | E2E `a real Chromium page renders where the chat card asks for it`; acceptance scenario 1 | — |
| Real Chromium, not a stand-in | `packages/gui-extensions/src/browser/chromium.ts` (`WebContentsView`) | 36 Electron specs on real Chromium; scenarios 1–8 | — |
| Read a page's real title back | browser `snapshot` / page tools | scenario 1 asserts the document title of the loaded page | — |
| Search and open a result | `click`, `fill`, `press`, `snapshot` | scenario 2 (type, submit, read three results, open one) | — |
| Multi-step work in one tab | tab inventory in `pane.ts`, cards keyed by tab | scenario 3 (walk, read installation steps, back/forward) | — |
| User takeover mid-task | `packages/plugin-browser/src/security.ts` handoff + generation fencing | scenario 4 natively; backend cases in `plugin-browser/test/security.test.ts` | — |
| Multiple tabs in one chat | per-tab pages and leases | E2E `two tabs in one chat show their own pages`, `take control applies to the tab whose card asked for it` | Two-tab *mixed-control* walk is manual (§7) |
| Chat switching | page belongs to the tab, not the card | E2E `leaving the chat keeps the page…`; scenario 6 adds scroll retention | — |
| Application restart | `packages/gui-extensions/src/browser/restore.ts` (`opencode.browser.dat`) | store-level unit tests only (`restore.test.ts`, `pane-embed.test.ts`) | Manual (§7); no restart harness |
| Error recovery | navigation guard and failure reporting in `chromium.ts`; card error states | scenario 8 (unresolvable host, recovery, closed tab) | Page crash and network loss are manual (§7) |
| Card UX (no toolbar, no address bar, no second window) | card header; `setWindowOpenHandler` deny | scenario 1 asserts one window, no card input, real header URL | — |
| DeepSeek tool calling | provider-agnostic `execute` tool; schemas | deterministic provider-shaped call test | LIVE DEEPSEEK NOT VERIFIED (§6) |
| Authorization and sandboxing | `security.ts`, panel/pane authorization, window `webPreferences` | plugin security suite, `pane-embed.test.ts`, E2E `another chat cannot look up this chat's tab` | — |

---

## 3. What this package adds

* `packages/desktop/e2e/browser/src/main.ts` — the harness fixture server gains a small local site
  (`/site`, `/site/search`, `/site/docs/spring-boot/{intro,install,security}`) with a real search form,
  three result links, and documents long enough to scroll. Purely additive; the pre-existing fixtures are
  untouched.
* `packages/desktop/e2e/browser/acceptance.spec.ts` — the scenario suite. It drives the page through the
  host's navigation boundary and through real mouse/keyboard input events, and asserts against the live
  document (`getURL`, `getTitle`, `innerText`, `scrollY`), the native bounds, window count and card state.
  Only the model that would write the browser call is absent; nothing about the page is mocked.

---

## 4. Scenario results

| # | Scenario | Result | What was asserted |
| --- | --- | --- | --- |
| 1 | Open a website and tell the title | **PASS** | `/site` loads in the card, presented at the card's viewport box; document title `OpenBots Acceptance Site` read from the live page; card header shows the report URL with no editable input; exactly one Electron window; exactly one native view |
| 2 | Search and open a result | **PASS** | Typed `Spring Boot documentation` through character events, Enter submitted, URL became `/site/search?q=…`, title `Results for Spring Boot documentation`; all three result titles read from the page; clicking the first result loaded `/site/docs/spring-boot/intro`; still one view |
| 3 | Multi-step documentation walk | **PASS** | Home → reference → install by clicking links; installation steps read from the real document; card back/forward moved that page and reported accurate `canGoBack`/`canGoForward`; one view throughout |
| 4 | User takeover mid-task | **PASS** (card half; backend enforcement proven in the plugin suite) | `AI_CONTROL` → `USER_CONTROL` through the card's bridge, which the harness answers the way the app's bridge does; the user's own link click navigated the same page while the user owned it; `Return to AI` returned to `AI_CONTROL`; same embed id and URL, new action continued in that page; nothing was recreated |
| 5 | Multiple tabs | **COVERED by existing E2E, not re-automated here** | `two tabs in one chat show their own pages`, `closing one tab leaves the other tab's page alone`, `take control applies to the tab whose card asked for it` |
| 6 | Chat switching | **PASS** | Left the chat and returned: same page, same embed, scroll position retained past 800 px, one view |
| 7 | Application restart | **MANUAL** (§7) | Restore store is unit-tested; no harness restarts the app |
| 8 | Error recovery | **PASS (partial)** | Unresolvable host `http://acceptance.invalid/` left the card owning a live, visible page, then the same card recovered on a good URL; closing the tab removed the view and the host refused further lookups |

Evidence captures from the run: [acceptance-site.png](wp-20i/acceptance-site.png) (the real site inside the
chat card, header showing the page URL and Take Control),
[acceptance-takeover.png](wp-20i/acceptance-takeover.png) (the same page after a control round trip).

---

## 5. Native rendering, manual interaction and takeover

Re-run in this package (`bun run test:e2e:browser`): **36 passed (32.5 s)** — the 29 rendering/interaction/
security specs, the 6 acceptance scenarios, and the metrics spec. So the WP-20H results for rendering,
scroll/resize/zoom, dialog occlusion, presenter handoff, per-tab isolation, mouse and keyboard input,
forms, selection, dropdowns, history, redirects, popup containment and ownership transitions all stand,
now with the acceptance scenarios on top.

Real input reached the page in the scenarios through `sendInputEvent` (mouse down/up at a point, character
events, named keys) — the same path a user's mouse and keyboard take — and the assertions read the document
afterwards rather than trusting the input call.

---

## 6. DeepSeek compatibility

* Deterministic: `packages/core/test/plugin/browser.test.ts` proves the provider-facing contract — the model
  sees one `execute` tool, its call reaches the browser plugin, the result carries `browser.tabs.open` /
  `browser.snapshot` rows with the tab, and the model-visible text includes the observed content. Nothing in
  that path is provider-specific, and no browser logic lives in provider code.
* Tool-call correlation, sequential calls, multiple calls in one response, tool errors, cancellation and
  takeover are covered by the plugin suites (`queue.test.ts`, `security.test.ts`, `permissions.test.ts`).
* **LIVE DEEPSEEK: NOT VERIFIED.** No paid request was made and no approval was requested for one. The
  manual smoke test is specified in §7.

---

## 7. Manual acceptance procedures

These are the parts of WP-20I that need a running application, a real model, or a platform this machine
does not have. They are written so a tester can follow them without reading the source.

### M1 — Live DeepSeek scenario 1 (needs an approved provider key)

1. Start OpenBots with a configured DeepSeek provider and open any project.
2. In a chat, send: *"Open https://example.com in the embedded browser and tell me the page title."*
3. Expected: DeepSeek selects a browser tool; a browser card appears **inside the chat message**; the real
   page renders in the card (no separate window); the answer states the page title *Example Domain*.
4. Then send: *"Now click the More information link and tell me the page heading."* Expected: the same card
   and tab update in place; the heading is read from the new page, not invented.
5. Record the provider, model, and both answers alongside any failure.

### M2 — Scenario 5, two tabs with mixed control

1. Ask the agent to open two different sites in two tabs of one chat.
2. Take Control of tab A and scroll/click there; confirm tab B keeps its own page and is unaffected.
3. Return tab A to the AI and confirm the agent can act on tab A while tab B behaves independently.
4. Close tab A; confirm tab B keeps working and no leftover native view remains.

### M3 — Scenario 7, application restart

1. Open a site in a chat, note the project, chat and URL.
2. Quit OpenBots normally (window close, not a crash).
3. Start OpenBots again. Expected: the last active **chat** opens, not Settings.
4. Expected: the card resolves a **newly created** native view for the stored tab; the page loads the stored
   URL. Unsaved page runtime state (in-page form text, JS state) is expected to be gone — that is not a defect.
5. Expected: no AI action from before the restart replays, and no control ownership is assumed before the
   backend authorizes it.

### M4 — Remaining error recovery

With the app running: navigate a card to a host that does not exist (DNS failure), to a page that never
answers (timeout), to a page whose element the agent is told to click is missing, then kill the page's
renderer process from the OS task list. Expected in each case: the card reports the failure, keeps the page
it had, and a following action still works. Then cancel an agent task mid-navigation and confirm it stops
without replaying.

### M5 — Windows 10, macOS, and 4 GB

Run `bun run test:e2e:browser` from `packages/desktop` on Windows 10, macOS Intel and macOS Apple Silicon;
run the metrics spec under a constrained-memory environment (for example a 4 GB VM) and record the numbers
the spec prints. Until that is done, those platforms and the 4 GB minimum remain unverified.

---

## 8. Security acceptance

No authorization bypass was found, and no security-relevant production code changed. Re-verified in this
package by the full browser suite: another chat cannot look up this chat's tab; a card for a missing or
unauthorized tab presents nothing; a refused handoff reports why and leaves the agent in control; the
backend refuses agent work while a handoff waits for the page to stop, drops queued actions from a superseded
generation, and forgets a closed tab's control; navigation policy refuses `file:`, `javascript:`, `data:`
and credential-bearing URLs; a page cannot leave through a new window; permissions, device permissions and
display-media requests all answer `false`; `contextIsolation: true`, `nodeIntegration: false`,
`sandbox: true` remain in place for the app windows and the embedded page.

---

## 9. Performance

`packages/desktop/e2e/browser/metrics.spec.ts`, executed in the full-suite run above. Metric: Electron
`app.getAppMetrics()` **working set** summed over the process tree, Windows 11, Electron 44.9.1, i7-1355U, 16 GB.

| Scenario | Working set | Processes |
| --- | --- | --- |
| Startup, no tabs | 339.7 MB | 4 |
| 1 embedded tab | 443.7 MB | 5 |
| 3 embedded tabs | 630.2 MB | 7 |
| 5 embedded tabs | 816.2 MB | 9 |
| After closing every tab | 377.4 MB | 4 |

Latency: tab open 115 / 99 / 85 / 89 / 105 ms; one navigation 30 ms. Closing every tab returned 438.8 MB and
the process count fell back to the pre-tab baseline, so no renderer was orphaned in this run.

Not measured: takeover and return-to-AI latency, CPU during idle, restart latency, and restart memory —
each needs either a backend in the loop or a restart harness (§7). **4 GB RAM is NOT VERIFIED**; this host has
~15.7 GiB and no constrained run was possible.

---

## 10. Test execution summary

| Command (package directory) | Result |
| --- | --- |
| `packages/desktop` `bun run test:e2e:browser` | **36 passed (32.5 s)** |
| `packages/desktop` `npx playwright test --config e2e/browser/playwright.config.ts acceptance.spec.ts` | **6 passed (7.0 s)** |
| repository root `bun run check` | **34/34 tasks successful** |
| `packages/desktop` `bun run typecheck` and `bun run typecheck:tsc` | clean |
| `packages/gui-extensions`, `packages/plugin-browser`, `packages/session-ui`, targeted `packages/core` | green (results in [WP-20H.md](WP-20H.md) §5, unchanged) |

The new spec lives in `e2e/`, which `packages/desktop/tsconfig.json` does not include — the same as the
existing specs. It was type-checked directly against the renderer's global declarations
(`tsc --strict --jsx preserve --jsxImportSource solid-js e2e/browser/acceptance.spec.ts e2e/browser/src/renderer/index.tsx`):
no error in the spec, only CSS side-effect import warnings from `@openbots/ui`, which that package's own
bundler configuration resolves.

---

## 11. Verdict

**ACCEPTED WITH LIMITATIONS.**

The workflow WP-20I asks for is demonstrated on real Chromium for everything short of a live model: a chat
card asks for a page, the page loads inside the chat, the agent-side actions search, click and walk a site in
one tab, the user takes control mid-task and hands it back with the page untouched, chat switching keeps the
page and its scroll, recoverable failures leave the user with a live page, and the backend refuses
unauthorized work. Security enforcement, resource reclamation and the two classified pre-existing failures
are unchanged from WP-20H.

The limitations are the same class WP-20H named, now with procedures attached: **LIVE DEEPSEEK NOT
VERIFIED**; macOS, Windows 10 and the 4 GB minimum NOT VERIFIED; application restart and page-crash recovery
verified only by store-level tests and manual steps; takeover/cancellation latency unmeasured; and no
single-process test that runs a real backend, a real provider and Electron together.

## 12. Files added or changed by WP-20I

| Path | Change |
| --- | --- |
| `packages/desktop/e2e/browser/acceptance.spec.ts` | New: six real-world acceptance scenarios against local fixtures |
| `packages/desktop/e2e/browser/src/main.ts` | Additive: the harness fixture server also serves the acceptance site |
| `doc/fix/evidence/WP-20I.md`, `doc/fix/evidence/wp-20i/*.png` | This report and its captures |
