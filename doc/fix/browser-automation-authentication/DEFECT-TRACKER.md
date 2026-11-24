# WP-F05 defect tracker — browser, popups, authentication

Branch `fix/OB-browser-auth`, base `origin/main@645147e8`, worktree `.worktrees/OB-browser-auth`.
Fixed = reproduced and the reproduction now passes; Open = confirmed, not fixed; Blocked = cannot be
exercised on this host.

## F-series — this work package

| ID | Sev | Defect | Root cause | Fix | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | P0 | No desktop test exercises the shipped browser pane, so pane/popup/layout defects cannot fail CI | The browser E2E harness (`e2e/browser/src/main.ts`, 749 lines) reimplements `gui-extensions/src/browser/pane.ts` (794 lines): own sessions, layouts, zoom, popups, input, authorization | None — needs the harness to construct `createBrowserPane` and the shipped `panel.tsx` | Both suites launch `out/main/index.mjs`; the only production imports are `chromium.ts` and `popup.ts` | Open |
| F2 | P1 | *the user's back, forward and reload drive the same page* failed deterministically (2/2): the page never navigated | The test clicked the fixture's `#next` at page coordinates; the link sits ~700 px down a ~340 px card view, so the native click landed outside the view | Scroll the link into view before measuring | 2 failed → **2 passed**, 4.8 s | Fixed |
| F3 | P1 | `bun test src/browser` failed on unmodified `main` (85 pass, 1 fail) | `auth.test.ts` still expected the pre-rebrand partition prefix `opencode-browser-`; the product emits `openbots-browser-` | Expectations updated to the shipped prefix | **86 pass / 0 fail**, 0.28 s, exit 0 | Fixed |
| F4 | P1 | Typing then Enter does not always submit a form: *scenario 2* passed in one full run, failed in the next, and failed 1 of 2 when repeated alone (URL stays `/site`) | Undiagnosed; focus/Enter delivery racing the character events in the native input path (`browser.type` uses it) | None | `--repeat-each=2`: 13 passed, 1 failed | Open |
| F5 | P2 | *a popup that cannot load shows an error and can retry* fails only in the full suite ("Target page, context or browser has been closed") | Suspected popup cleanup between consecutive popup scenarios; the scenario passes alone | None | Full run: fail; `-g "cannot load" --repeat-each=2`: **2 passed** | Open |
| F6 | P2 | Every `packaged.spec.ts` browser test fails with `openbots-cli.exe ENOENT` | This worktree has no packaged build; the bundled CLI is a CI artifact, not an npm package | None in this pass | Error text recorded in the report §3 | Blocked |
| F7 | P2 | `bun install --frozen-lockfile` aborts (`@sentry/server-utils`); with `--linker=hoisted` the desktop E2E cannot find `vite`, `@playwright/test` or `.bin` | Bun isolated vs hoisted layout in a fresh worktree | Local junctions for `vite`, `.bin`, `@playwright` (ignored `node_modules`) | Install 2,203 packages, 46.8 s, exit 0 | Open (toolchain) |

## Carried forward

| ID | Item | Status |
| --- | --- | --- |
| F04 P1 | Packaged app looked for `service-fix.json` (uncommitted fix in `.worktrees/OB-packaged-startup`) | Fixed but unmerged; packaged scenarios here are built on the unfixed base |
| F04 D20 | CI blocked by a billing annotation | Open |
| F04 P8 | `bun run check` (oxlint) allocator failure | Open (host) |

## Verification summary

| Area | Result |
| --- | --- |
| Browser unit suite | 86 pass / 0 fail |
| Challenge detection | 40 pass / 0 fail |
| Browser E2E (harness) | 53 pass, 1 skipped, 6 failed — 5 packaged (F6), 1 flaky (F4) |
| Production pane | **Not exercised** (F1) |
| Real identity providers | **Blocked** — no accounts |
| Packaged browser | **Not run** (F6) |
| macOS | **Not tested** — no host |

## BR series — WP-R05 (base `origin/main@e8211fdf`, host Windows only)

Verified = reproduced/observed in this pass. Partial = unit-level or code-level only. Open = confirmed gap, not fixed.
Blocked = cannot be exercised on this host.

| ID | Issue | Status after WP-R05 | Evidence |
| --- | --- | --- | --- |
| BR-01 | E2E uses a duplicated harness | **Open** — harness still owns sessions/layout/partitions (`harness-*`); it does import production `chromium.ts` and `popup.ts` | `e2e/browser/src/main.ts:330-337,374-375`; `PRODUCTION-BROWSER-VERIFICATION.md` §3 |
| BR-02 | Production panel not verified | **Open** — `pane.ts`, `panel.tsx`, `ipc.ts`, `restore.ts`, `history.ts` not driven | same |
| BR-03 | Popup lifecycle instability | **Partial** — 5 popup scenarios pass, incl. previously flaky one; nested/multi-popup untested | `POPUP-LIFECYCLE.md` |
| BR-04 | Authentication verification incomplete | **Blocked** — no identity provider or account | `AUTHENTICATION-MATRIX.md` |
| BR-05 | CAPTCHA handling | **Partial** — detection 40/40 units; no live challenge, no continuation scenario | `AUTHENTICATION-MATRIX.md`, `READINESS.md` |
| BR-06 | Browser navigation failure | **Verified fixed** (F2 scroll-into-view fix; navigation scenarios pass) | 54/54 E2E |
| BR-07 | Missing packaged CLI executable | **Blocked** — `dist/win-unpacked/resources/openbots-cli.exe` absent; 6 packaged tests fail ENOENT | `PACKAGED-BROWSER-REPORT.md` |
| BR-08 | Session partition inconsistencies | **Partial** — `openbots-browser-${profile}` asserted in units (`auth.test.ts`); no two-project run | `SESSION-PERSISTENCE.md` |
| BR-09 | Authentication persistence | **Blocked** — no provider; restart scenario not run | `SESSION-PERSISTENCE.md` §3 |
| BR-10 | Popup/parent communication | **Partial** — opener left to Chromium; no `postMessage` completion scenario | `POPUP-LIFECYCLE.md` §3 |
| BR-11 | Automation cancellation | **Open** — queue units pass; no cancellation during navigation/click/submit/download | `AUTOMATION-VERIFICATION.md` §4 |
| BR-12 | Project-scoped browser security | **Partial** — ownership rules unit-tested (`security.ts`, 91/91); no two-project packaged run | `BROWSER-SECURITY.md` §2 |
| BR-13 | External browser authentication handoff | **Blocked** — setting exists, no scenario executed | `AUTHENTICATION-MATRIX.md` |
| BR-14 | Browser resource cleanup | **Not measured** — no process-count assertion during or after a run | `STRESS-TEST-REPORT.md` §4 |
| BR-15 | Cross-platform verification | **Blocked** — Windows only; no macOS/Linux host | `READINESS.md` |

### Recommended first fix

BR-01/BR-02: point the browser E2E at `createBrowserPane`, the shipped `panel.tsx` and `ipc.ts`. Every remaining browser
claim depends on the suite exercising the code that ships, and today the pane, panel and IPC layer cannot fail CI.

## P0 closure update — 2026-11-24

Branch `feature/OB-browser-p0`, base `origin/main@9c1add58`. This table updates the existing IDs above; no new
tracking IDs were created. `Fixed` means the reproduction now passes on this host, not that every related
scenario exists.

| Existing ID | Current state | Evidence |
| --- | --- | --- |
| F1 (shipped pane untested) | **Fixed** | `e2e/browser-app/browser-app.spec.ts` launches `out/main/index.mjs`; 4/4 passed |
| F2 (back/forward/reload) | **Fixed** | BT-05/BT-06 passed in the final 4/4 run |
| F3 (partition prefix) | **Fixed** | 86/86 gui browser tests passed |
| F4 (form Enter flake) | **Open** — not reproduced in the final harness run | 54 passed, 1 skipped; no repeated flake campaign was run |
| F5 (popup cleanup in full suite) | **Open** — not reproduced in the final harness run | 54 passed, 1 skipped; no repeat-each campaign was run |
| F6 (packaged CLI absent) | **Blocked** | All 5 `packaged.spec.ts` failures are `openbots-cli.exe ENOENT` |
| F7 (worktree install layout) | **Not applicable to this worktree** | Existing `.w/r09f` dependencies were reused |
| BR-01/BR-02 (harness instead of shipped pane) | **Fixed** for the covered flows | Real pane, panel, IPC and native views: BT-01, BT-05/06, BT-07, BT-08 |
| BR-03 (popup lifecycle) | **Verified** for managed `window.open` → tab, single native window, shared session | BT-07 |
| BR-04 (authentication) | **Blocked** | No identity provider or account contacted |
| BR-05 (CAPTCHA) | **Partial** | Detection units only; no live challenge, no bypass attempted |
| BR-06 (navigation failure) | **Verified** | Harness failure/recovery scenarios pass; no new regression |
| BR-07 (packaged CLI) | **Blocked** | Same missing `openbots-cli.exe` |
| BR-08/BR-09 (partitions and persistence) | **Partial / Blocked** | Partition policy passes units; no two-project restart run |
| BR-10 (popup/parent communication) | **Partial** | Popup adoption proven; no `postMessage` completion scenario |
| BR-11 (cancellation) | **Open** | Queue units pass; no cancel during navigation, form submission or download |
| BR-12 (project-scoped security) | **Partial** — stronger, not complete | Cross-chat/tab denial and popup partition sharing pass; no packaged two-project run |
| BR-13 (external browser handoff) | **Blocked** | No scenario executed |
| BR-14 (resource cleanup) | **Not measured** | No process/memory assertion around the suite |
| BR-15 (cross-platform) | **Blocked for macOS** | Windows 11 only; no macOS host |

New coverage added by this update (not new defect IDs): application screenshot bridge, structured browser and
application screenshot metadata, inline PNG evidence, and agent-driven `browser.tabs.open` +
`browser.screenshot` + `screenshot.capture` in the shipped application. See `R09F-REPORT.md` §7 for commands,
results and the full P0 matrix.
