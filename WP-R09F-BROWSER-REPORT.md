# WP-R09F — Built-in Browser Integration and Verification

- Repository: `https://github.com/b20vineeth/openBots`
- Base: `origin/main` @ `03ace4c6`
- Branch: `fix/OB-browser-runtime` · Worktree: `.w/r09f`
- Host: Windows 11 x64, Bun 1.4.4, Electron 44.9.1, **no macOS host**
- Captured: 2026-11-23

**Status: PARTIAL — implemented and verified on Windows; real third-party
authentication and macOS are not verified. One defect found and fixed: the browser-settings
acceptance suite had been failing in its own setup, so browser mode selection was never actually
exercised.**

---

## 1. Repository, branch, worktree, HEAD

| | |
| --- | --- |
| Repository | `github.com/b20vineeth/openBots` |
| Base | `origin/main` `03ace4c6` (fetched, unchanged) |
| Branch | `fix/OB-browser-runtime` (new) |
| Worktree | `.w/r09f` |
| HEAD before work | `03ace4c6` |

Prior packages: WP-R09A (`fix/OB-r09a-verified-baseline`) and WP-R09C (`fix/OB-security-hardening`)
are **unmerged**; WP-R09D (`ae072637`) and WP-R09E (`fix/OB-agent-sdk`) are merged. Browser-related
history is merged too: `feature/OB-official-extensions` (#159) is part of this base.

## 2. Existing browser architecture

Two cooperating halves, both pre-existing and reused unchanged:

- **Desktop pane (GUI extension).** `packages/gui-extensions/src/browser/` — `chromium.ts` (1 874
  lines) owns `WebContentsView` creation, attachment, partitions and navigation; `pane.ts` (794)
  is the chat-side pane host; `panel.tsx` (1 515) is the browser panel UI including challenge
  handover; `popup.ts` (376) and `popup-window.ts` (158) manage popups; `ipc.ts` (160) is the
  renderer bridge; `model.ts` (589) is the reactive state; `policy.ts` enforces URL/file policy;
  `files.ts` (134) is downloads/uploads; `restore.ts`, `zoom*.ts`, `history.ts`, `analysis.ts`,
  `diagnostics.ts`, `profiling.ts`, `lighthouse.ts`, `cdp.ts` complete the surface.
- **Agent side.** `packages/plugin-browser/src/tools.ts` registers the `browser.*` tool namespace
  from `Browser.Operations` (`rpc.ts`) with per-call authorization
  (`security.ts`), permission prompts for data egress (`permissions.ts`), upload staging
  (`files.ts`), and URL normalisation. `packages/core/src/playwright/` provides the legacy
  `playwright_*` tools, which can either `chromium.launch(...)` or `chromium.connectOverCDP(...)`
  — i.e. attach to the desktop browser rather than only driving a separate instance.

## 3. Source-file references

`packages/gui-extensions/src/browser/{chromium,pane,panel,popup,popup-window,ipc,model,policy,files,restore,zoom,cdp,challenge}.ts(x)`,
`packages/gui-extensions/src/browser/auth.ts` (partition naming),
`packages/plugin-browser/src/{tools,rpc,connection,security,permissions,files}.ts`,
`packages/core/src/playwright/{driver,runner}.ts`,
`packages/util/src/authentication-challenge.ts` (shared sign-in/CAPTCHA classification),
`packages/session-ui/src/tools/tool-renderer.tsx` (browser tool card).

## 4. Implemented functionality

| Area | Status | Evidence |
| --- | --- | --- |
| BR-01 tabs: create/close/switch/navigate/back/forward/reload, title, loading, errors | **VERIFIED** | `e2e/browser-app` BT-01, BT-05/06; `e2e/browser` "two tabs in one chat show their own pages", "closing one tab leaves the other tab's page alone", "a tab closed while its page is still loading leaves nothing behind", "a page that cannot load says so and the same card recovers" |
| BR-02 popups → managed tabs | **VERIFIED** | BT-07 ("a popup opened by the page becomes a managed tab"); "a page cannot leave the embedded browser through a new window" |
| BR-03 session partitions, cookie/auth continuity, isolation | **VERIFIED** | "an OIDC redirect keeps its HttpOnly SameSite cookie through navigation, reload, and logout"; "another chat cannot look up this chat's tab"; `browserPartition()` in `auth.ts` |
| BR-04 third-party authentication | **PARTIALLY IMPLEMENTED / NOT VERIFIED** | Sign-in and verification pages are classified by `authentication-challenge.ts` and handed to the user; real Google/Microsoft/Atlassian/SSO flows were **not** executed |
| BR-05 CAPTCHA manual continuation | **IMPLEMENTED, VERIFICATION PENDING** | `panel.tsx` hands control to the user once per challenged page, blocks resumption while the challenge persists (`resumeAutomation` returns early), and offers explicit resume/cancel; no automated end-to-end test drives it |
| BR-06 agent automation through registered tools | **VERIFIED (unit + registry)** | `plugin-browser` 91 tests; `playwright_*` present in the live registry (probed) and `browser.*` registered per operation |
| BR-07 browser/chat integration, control handoff, history | **VERIFIED** | "the user takes control mid-task, types in the page, and hands it back unchanged", "a handoff the backend has not answered is not the user's yet", "a refused handoff says why and leaves the agent in control", "records the process memory of embedded Chromium views" |
| BR-08 security | **VERIFIED (unit)** | `policy.ts` (scheme/credential/workspace-file refusal), `security.ts` per-operation authorization token, `permissions.ts` egress approval, "a navigation the host refuses says so and keeps the page", "a card for a missing or unauthorized tab presents nothing" |
| BR-09 downloads/uploads | **PARTIALLY VERIFIED** | `files.ts` + `files.test.ts`; no real-app download scenario executed |
| BR-10 recovery/cleanup | **PARTIALLY VERIFIED** | tab-close cleanup, page-restore tests, and installer/packaged cleanup suites exist; no renderer-crash scenario executed in this package |

## 5. Missing functionality

- No automated test interrupts automation with a CAPTCHA and resumes it (BR-05 steps 1–7 are
  implemented in the panel, not exercised).
- No real-app download or upload scenario.
- No renderer/tab crash recovery scenario in the shipped app.
- Real identity-provider flows (Google, Microsoft Entra, Atlassian, corporate SSO) are untested
  because no accounts, credentials or permission to automate them were available.

## 6. Identified defects and root causes

### D1 — the browser-settings acceptance suite never ran (P1, fixed)

`e2e/settings/browser-settings.spec.ts` failed in `beforeAll` at
`quote/harness.ts:225` waiting for `[data-component="composer-editor"]` after clicking
*New chat in Browser Settings*. Reproduced twice on the unmodified tree.

Root cause: the spec created its project with `createProject()`, which uses the **Create Project
dialog without a root**. A session in a rootless project falls back to the **user's home
directory**, and that Git snapshot can outlast the 60 s composer wait — the hazard is already
documented on `createProjectAt` in the same harness. The browser had nothing to do with it: the
suite died before opening a single page, so browser mode selection and the side-pane link flow were
never verified by CI or by hand.

### D2 — packaged browser tests cannot run here (environment)

`e2e/browser/packaged.spec.ts` (5 tests) fails with
`spawnSync …\dist\win-unpacked\resources\openbots-cli.exe ENOENT`: the packaged build is not
produced in a development worktree. Not a product defect; recorded as a prerequisite.

### D3 — two agent-facing browser surfaces (observation, not changed)

Built-in agents recommend `playwright_*` (core, can attach over CDP) while the desktop exposes
`browser.*` (pane operations). Both are registered and both are reachable; the probe of the live
registry confirms the `playwright_*` names exist. Consolidating them is a product decision, not a
defect, and the package constraints forbid a second engine, so nothing was changed.

## 7. Implemented fixes

`packages/desktop/e2e/settings/browser-settings.spec.ts` now creates its project with
`createProjectAt(...)` rooted at the harness workspace, exactly as `e2e/browser-app` already does,
so the suite exercises browser settings instead of dying in setup. No product code changed, because
the audit found no product defect in the browser surface.

Result: the suite went from *1 failed / 1 skipped* to **2 passed**.

## 8. Modified source files

```
packages/desktop/e2e/settings/browser-settings.spec.ts   project created with a fixture root
```

## 9. Browser tool registration results

Probed against the live registry of the production instance graph (temporary test, deleted
afterwards): the registry contains `playwright_launch`, `playwright_navigate`, `playwright_click`,
`playwright_fill`, `playwright_type`, `playwright_select`, `playwright_screenshot`, tab and download
operations, alongside core tools (`read`, `shell`, `script_execute`, `build_verify`, `subagent`,
`spreadsheet`, `knowledge-base`, …). The desktop registers the `browser.*` namespace per operation
with `permission: "browser"`, `namespace: browser.<group>` and Code Mode enabled, so authorization is
enforced at the tool boundary rather than by the UI.

## 10. Automated test results

| Command (package directory) | Result |
| --- | --- |
| `packages/plugin-browser`: `bun test` | **91 pass, 0 fail** |
| `packages/gui-extensions`: `bun test src/browser` | **86 pass, 0 fail** |
| `packages/core`: `bun test test/builtin-agent-tools.test.ts` (registry contract) | **3 pass, 0 fail** |
| `bun run check` (repo root) | **34/34 successful** |

## 11. Actual Electron E2E results

| Suite | Result |
| --- | --- |
| `bun run test:e2e:browser-app` (shipped app: pane, IPC, partitions) | **3 passed (17.2 s)** — BT-01 open+load, navigation controls, popup→managed tab |
| `bun run test:e2e:browser` (embedded-browser harness, 59 tests) | **54 passed, 5 failed (1.4 m)** — all 5 failures are `packaged.spec.ts` requiring an unbuilt package (D2) |
| `playwright test … browser-settings` (shipped app, after the fix) | **2 passed (19.0 s)** — built-in mode opens the site in the side pane; external mode records a system-browser launch and survives restart |

Coverage worth naming from the 54 passing browser tests: chat-card page presentation and clipping,
scroll/resize/zoom follow, two tabs with independent pages, per-chat tab isolation, take-control
handoff and refusal, OIDC cookie continuity through navigation/reload/logout, new-window boundary,
and embedded-view process memory recording.

## 12. Popup and authentication verification

- **Popups:** verified — `window.open` and `target=_blank` become managed tabs (BT-07), one page
  cannot escape through a new window, and popup lifecycle/close is covered by
  `popup-window.test.ts`.
- **OAuth/OIDC mechanics:** verified with a local fixture — a redirect keeps an `HttpOnly`,
  `SameSite` cookie through navigation, reload and logout, which is the mechanism real OAuth
  callbacks depend on.
- **Real providers:** **not verified.** Google sign-in, Google "unusual traffic", Microsoft Entra,
  Atlassian and corporate SSO were not exercised; no account or authorization was available. The
  code classifies those pages and hands them to the user rather than automating them, and it never
  spoofs a user agent or bypasses a security control. BT-08's external-browser fallback is
  implemented as the "External Browser" mode (verified to record a system-browser launch and persist
  the choice), not as an embedded-authentication workaround.

## 13. CAPTCHA manual-continuation verification

Implemented, not end-to-end tested. `panel.tsx` classifies a verification page, hands ownership to
the user once per challenged page (so agent tools stop), shows a dedicated notice, refuses
resumption while the challenge page is still showing, and offers *Cancel automation*
(`STOPPED`). The unit tests for the classifier live in
`packages/util/src/authentication-challenge.test.ts` and pass. BT-09/BT-10 are therefore
**IMPLEMENTED / VERIFICATION PENDING**, not verified: no automated scenario drives an automation
into a challenge and back out.

## 14. Browser security results

Verified by unit and harness tests: URL scheme and credential refusal, workspace-file containment,
per-operation authorization bound to a takeover token, egress approval for page data crossing the
machine, upload staging, and refusal notices that keep the page. Prompt-injection resistance is
structural — page content is labelled untrusted in every tool result, tool output is schema-decoded
and a protocol mismatch explicitly forbids retry ("it may already have run"), and permissions come
from the tool boundary, so a page cannot grant itself capability. BT-21 remains
**IMPLEMENTED, no dedicated malicious-page scenario executed**.

## 15. Windows verification

Everything above ran on Windows 11. Two host prerequisites bit this package and both are RECORDED
prerequisites, not product defects: the Electron distribution needs
`icacls … /grant *S-1-15-2-1:(OI)(CI)(RX)` before the AppContainer renderer can launch, and
`MSYS_NO_PATHCONV=1` is required or Git Bash rewrites `/grant` into a path. In this worktree the
Electron binary also had to be installed manually (`node install.js`) because the store copy had no
`dist`.

## 16. macOS verification

**BLOCKED — no macOS host.** Popup handling, partitions and the challenge handover are
platform-independent code, but nothing was executed there.

## 17. Screenshots

Committed with this report:

- `doc/audit/screenshots/browser-app/20261123T090735Z-03ace4c/` — shipped-app browser: loaded page,
  navigation, popup tab.
- `doc/audit/screenshots/browser/20261123T091054Z-03ace4c/` — embedded-browser harness run.
- `doc/audit/screenshots/settings/…` — browser settings modes (built-in, external, restart).

## 18. Remaining gaps

| ID | Gap | Severity |
| --- | --- | --- |
| B1 | Real Google / Microsoft / Atlassian / SSO authentication unverified | **P1** |
| B2 | CAPTCHA interruption and continuation has no automated scenario (BT-09/BT-10) | **P1** |
| B3 | macOS never executed | **P1** |
| B4 | Packaged-build browser tests blocked without a packaged build (BT-18/22 partly) | P1 (env) |
| B5 | Real-app download/upload and renderer-crash scenarios not executed (BT-17/BT-19) | P2 |
| B6 | Two agent-facing browser surfaces (`browser.*`, `playwright_*`) remain unreconciled | P2 |
| B7 | WP-R09A and WP-R09C still unmerged, so `main` lacks the verified baseline and hardening | **P1** |

## 19. Commit SHA and PR status

- Branch `fix/OB-browser-runtime`, based on `03ace4c6`; committed and pushed (SHA in the completion
  message; remote verified identical).
- **Not merged.** No PR opened: `gh` is unavailable on this host.
  Compare: `https://github.com/b20vineeth/openBots/compare/main...fix/OB-browser-runtime`

## Acceptance gate

| Criterion | State |
| --- | --- |
| Tabs work in the actual application | **VERIFIED** |
| Popup lifecycle reliable | **VERIFIED** |
| Sessions isolated appropriately | **VERIFIED** (per-chat and per-profile partitions) |
| Agent automation through registered tools | **VERIFIED (unit/registry)**; app-driven automation not scripted |
| Authentication redirects for supported flows | **VERIFIED** for OIDC mechanics; real IdPs unverified |
| Unsupported embedded SSO has a secure documented fallback | **IMPLEMENTED** (External Browser mode; sign-in pages handed to the user) |
| CAPTCHA interruptions allow manual continuation | **IMPLEMENTED, VERIFICATION PENDING** |
| Cancellation works | **VERIFIED** (`STOPPED` control, refused handoff keeps agent in control) |
| Security restrictions enforced | **VERIFIED (unit)** |
| Downloads respect permissions | **PARTIALLY VERIFIED (unit only)** |
| Crash recovery and cleanup | **PARTIALLY VERIFIED** |
| Mandatory automated tests pass | **pass** (180 unit + 59 e2e minus 5 packaged) |
| Real Electron E2E tests pass | **57/57 non-packaged** |
| Windows/macOS verification | **Windows yes; macOS BLOCKED** |
| No unresolved P0 browser defects | **none found** |

**Decision: PARTIAL.** No P0 browser defect exists on Windows. VERIFIED is blocked by B1 (real
provider authentication), B2 (CAPTCHA scenario), B3 (macOS) and B4 (packaged build).
