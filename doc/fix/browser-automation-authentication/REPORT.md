# WP-F05 — Browser automation, popup management and authentication stabilization

**Status: audit and partial verification complete; WP-F05 acceptance criteria are NOT met.**
This package did not produce three of its exit conditions (production-panel verification, real
identity-provider verification, packaged browser tests), so it is not releasable and no product
behaviour is claimed as fixed beyond the two items in §4. Nothing was committed, pushed or merged.

| Item | Value |
| --- | --- |
| Repository | `openbots-dev` (`b20vineeth/openbots-dev`) |
| Worktree | `.worktrees/OB-browser-auth` (main checkout and the F01–F04 worktrees untouched) |
| Branch | `fix/OB-browser-auth`, created from `origin/main` |
| HEAD | `645147e8` — `Merge pull request #140 from b20vineeth/feature/OB-automated-screenshots` |
| `origin/main` when audited | `645147e8` (fetched 2026-11-22; no newer commits) |
| Host | Windows 11, Bun 1.4.4, Electron from the workspace lockfile. **No macOS host.** |

## 1. Repository audit

- **PR #130** (`fix/OB-browser-popups`) is merged: merge `c0abdb8d`, carrying `1fce984b`
  *open approved popups in managed browser windows* and `f5887581` *adopt foreground popups as
  managed browser tabs*.
- **PR #132** (`fix/OB-browser-captcha`) is merged: merge `03a31cb7`, carrying `17613cd0`
  *treat a security check as a challenge that pauses automation*.
- No work package relevant to this brief is unmerged on `main`. WP-F04's registration-name fix is
  **not** on `main` (it is uncommitted in `.worktrees/OB-packaged-startup`), so the packaged
  scenarios that depend on a packaged backend have the F04 defect underneath them here.
- Browser code is not a separate framework: it is one Electron implementation used by three
  consumers — the in-chat embed, the right-side pane, and the agent tool surface.

## 2. Existing infrastructure (what is reused, not replaced)

| Layer | Location | Role |
| --- | --- | --- |
| Pane host | `packages/gui-extensions/src/browser/pane.ts` (794 lines) | Owns one chat's tabs, native `WebContentsView`s, layouts reported from the renderer, restore, zoom, popups, partition |
| Page | `.../browser/chromium.ts` | One `WebContents`, URL policy, downloads, dialogs, crash handling, input |
| Popups | `.../browser/popup.ts` (376), `popup-window.ts` (158) | Adopted `window.open` targets, compact chrome, ownership chain, budget of 4 |
| Pane UI | `.../browser/panel.tsx`, `bar.css`, `tabs.css`, `pane-embed.ts` | The shipped right-side surface and its embed handoff |
| Renderer/main wiring | `.../browser/main.ts`, `ipc.ts`, `contract.ts` | `BrowserPane` IPC provider, loaded lazily on first register |
| Agent tools | `packages/plugin-browser/src/{tools,connection,permissions,queue,files,rpc}.ts` | One `browser` tool with `tabs.open/list/focus/close`, `navigate`, `back`, `forward`, `reload`, `click`, `type`, `scroll`, `select`, `text`, `snapshot`, `inspect`, `wait`, `screenshot`, `files.*`, `evaluate`, `dialog` |
| Challenge rule | `packages/util/src/authentication-challenge.ts` | Pure function over URL/status; shared by the chat status and the pane |
| Partition | `.../browser/auth.ts` | `openbots-browser-<profile>`, `persist:` when the profile is persistent |
| Desktop E2E | `packages/desktop/e2e/browser/*.spec.ts` + `src/main.ts` | Browser acceptance, embed, popup, zoom, metrics, packaged |
| Component tests | `packages/app/component-tests/browser-pane*.spec.ts` | The panel's DOM behaviour against a fixture |
| Unit tests | `packages/gui-extensions/src/browser/*.test.ts` (15 files) | Policy, address bar, restore, refs, zoom, popups, network routes, challenge |

## 3. Confirmed findings

### F1 (P0 — verification gap, confirmed) The browser suites do not run the production pane

Every browser spec launches `packages/desktop/e2e/browser/out/main/index.mjs`, built from
`packages/desktop/e2e/browser/src/main.ts`. That file is a **749-line reimplementation** of the
production pane: its own session inventory, layouts, zoom pages, popup set, click/type input path
and `browser.pane.unavailable` authorization. The production module it mirrors is
`packages/gui-extensions/src/browser/pane.ts` (794 lines). The suites import only `chromium.ts` and
`popup.ts` from production and replace everything above them.

Consequence: a defect in `pane.ts`, `main.ts` (extension), `panel.tsx`, `pane-embed.ts` or the
renderer's layout reporting cannot fail any desktop browser test. This is exactly the gap the brief
names, and it is **not closed** in this package — closing it means making the harness construct the
real `createBrowserPane(...)` with a real `windows`/`serverEndpoints`/`storage`/`refs`/`embeds`
context and rendering the real `panel.tsx`, which is a work item of its own.

### F2 (P1 — test defect, fixed) A navigation test clicked a link outside the view

`embedded-browser.spec.ts` › *the user's back, forward and reload drive the same page* clicked
`#next` by reading its rect and sending a native mouse event at those coordinates. The card's page
area is ~340 px tall on this host while the fixture's content is ~700 px, so the link sat outside
the view and no input could land on it; the assertion `url contains /next` then failed at the first
step, and back/forward/reload were never exercised. Reproduced 2/2 standalone.
Fix: scroll the link into view inside the page, then measure (the same thing the file's own `click`
helper already does). Result: pass 2/2 in 4.8 s; the whole history path is now exercised.

### F3 (P1 — stale test, fixed) The partition test asserted the pre-rebrand prefix

`auth.test.ts` expected `opencode-browser-<profile>`; the product emits `openbots-browser-<profile>`.
The browser unit suite therefore failed on unmodified `main`: 85 pass, 1 fail, exit 1.
Fix: expectations updated to the shipped prefix. Result: **86 pass, 0 fail, 0.28 s, exit 0**.

### F4 (P1 — flaky, open) Typing + Enter sometimes does not submit

`acceptance.spec.ts` › *scenario 2: a search runs and the first result opens in the same page* passes
in one full-suite run and fails in the next; repeated 2× on its own it failed 1 of 2. The URL stays
at `/site`, i.e. the form never submitted after `type(id, "#q", …)` and `key(id, "Enter")`. This is
the input path an agent's `browser.type` uses, so it is a real reliability question (focus or
Enter delivery racing the character events), not only a test problem. Not diagnosed further here.

### F5 (P2 — order-dependent, open) One popup test fails only in the full suite

`popup.spec.ts` › *a popup that cannot load shows an error and can retry* failed with
"Target page, context or browser has been closed" in the full run, but passes 2/2 standalone (4.5 s).
It runs after the other popup scenarios in the same application, which points at popup cleanup
between tests rather than at the unreachable-target path itself.

### F6 (P2 — environment, open) Packaged browser scenarios cannot run in this worktree

All five `packaged.spec.ts` tests fail with
`spawnSync …/dist/win-unpacked/resources/openbots-cli.exe ENOENT` — this worktree has never been
packaged, and the bundled CLI is a CI artifact (`@openbots/cli-windows-x64-baseline` is not on npm).
Constructing it needs the F04 build sequence (local CLI build + `package:win`, roughly 20 minutes
plus the NSIS step), which was not repeated in this pass. These are **not** product failures, and
they are **not** passes either: BR-26 remains unverified.

### F7 (P2 — toolchain, open) Bun's isolated linker breaks the desktop E2E entry points

`bun install --frozen-lockfile` aborts on `@sentry/server-utils` (same as F04 P6); with
`--linker=hoisted` the install succeeds (2,203 packages, 46.8 s) but `packages/desktop/node_modules`
ends up with only `vite-plugin-solid`, so `bun run test:e2e:browser` cannot find `vite`,
`@playwright/test` or the `.bin` shims. Worked around locally with directory junctions for
`vite`, `.bin` and `@playwright` (all inside ignored `node_modules`); no repository change.

## 4. Changed files

| File | Change | Why |
| --- | --- | --- |
| `packages/gui-extensions/src/browser/auth.test.ts` | partition prefix `opencode-` → `openbots-` | F3: the unit suite failed on `main` |
| `packages/desktop/e2e/browser/embedded-browser.spec.ts` | scroll the `#next` link into view before clicking | F2: the history test never reached the product |

No production code was changed, because no production defect was confirmed in this pass. That is a
result of the audit, not a claim that the pane is defect-free: F1 means the pane's own behaviour is
largely untested, and F4 is a live reliability question in the production input path.

## 5. Browser architecture as shipped

- A chat owns one pane binding; the pane owns up to **12 tabs** (`MAX_TABS`) and **4 popups**
  (`MAX_POPUPS`), each tab one `WebContents` inside a `WebContentsView`.
- The renderer reports the rectangle the page should occupy; the pane applies it in DIPs, so a
  window zoom is compensated. Embeds (`pane-embed.ts`) hand the same view to a chat card and back,
  authorized by `(pane, window, sessionID, tabID)`; anything else fails `browser.pane.unavailable`.
- Tabs persist as `Browser.State` in `restore.ts` and are re-created on the next pane load, within
  the same budget.
- Navigation goes through `policy.ts` (`destinationOrigin`, `fileURLWithin`, `refusal`); downloads
  are validated to a destination root; `evaluate`, `files.upload`, `files.drop`, `files.get` and
  `dialog.accept` are gated as `browser.sensitive` per origin.
- The agent surface is one `browser` tool with the actions listed in §2; `connection.ts` queues per
  attachment, `security.ts`/`permissions.ts` scope approvals to a site.

## 6. Popup lifecycle as shipped

1. A page calls `window.open`. `chromium.ts` marks the request; Electron creates the target.
2. `pane.ts` adopts that exact `WebContents` into a `WebContentsView` (returning a different target
   makes Electron abort the open), guarded by an `adopted` set so a target is adopted once.
3. A foreground, user-initiated request opens `popup.ts`'s `BrowserWindow` — same partition, same
   network and policy — with compact chrome (`POPUP_TOOLBAR_HEIGHT`), the opener's tab as
   `openerID`, and an `owner` chain for nested popups.
4. Closing an opener closes its descendants; the budget refuses a fifth popup.
5. Authentication hosts (`AUTHENTICATION_HOST` in `pane.ts`) may stay native windows instead of
   tabs, because Google/Microsoft sign-in can refuse an embedded document.
6. An OAuth popup shares the opener's `persist:` partition, so the callback lands in the session
   that started it.

## 7. Authentication compatibility

| Mechanism | Supported by the shipped browser | Verified in this pass |
| --- | --- | --- |
| OAuth 2.0 / OIDC redirect in the same tab | Yes — same partition, `sameSite`/HttpOnly cookies kept (spec *an OIDC redirect keeps its HttpOnly SameSite cookie through navigation, reload, and logout* passes on the harness) | Harness only |
| OAuth popup flow | Yes — popup shares opener partition (*an OAuth popup keeps the opener's session* passes) | Harness only |
| Google sign-in | Recognised as a challenge; `accounts.google.com` allowed as a native window | **Not verified** (no test account) |
| Microsoft Entra ID | Recognised (`login.microsoftonline.com`, `login.microsoft.com`, `login.live.com`) | **Not verified** (no test account) |
| Okta / Ping / Auth0 / OneLogin / Duo | Recognised hosts and `/mfa`, `/saml`, `/sso` paths | Detection unit tests only |
| Corporate SAML SSO | Recognised via `adfs`/`sso`/`idp` labels and SAML paths; external system browser available | **Not verified** (no tenant) |
| MFA | Detection hands control to the user; no automated entry | Detection unit tests only |
| Official API / MCP / CLI | Unchanged by this package; the browser is not used to extract credentials | Not exercised here |

Enterprise applications from the brief (Jira Cloud, Azure DevOps, Kibana, AWS Console, Argo CD,
Teams, Outlook, SharePoint, GitHub, Figma) were **not** exercised against live tenants. No live
authentication was performed, so nothing in this package is reported as verified live sign-in.

## 8. CAPTCHA behaviour

- Detection is a pure rule (`@openbots/util/authentication-challenge`): captcha vendors' own
  challenge documents (`challenges.cloudflare.com`, `www.recaptcha.net`), Google's "unusual
  traffic" host, `accounts.google.*`, captcha paths, and a documented provider/path/label table.
  **40 tests pass, 0 fail** in `packages/util`.
- A challenge pauses automation and hands control to the user; the pane surfaces it, and the agent
  tool returns the pending state rather than driving the challenge. PR #132 is what made a security
  check count as a challenge.
- There is no CAPTCHA bypass, no fingerprint spoofing, no stealth plugin and no solver in the tree,
  which matches §6's prohibition. Deterministic fixtures for the challenge lifecycle and live
  verification against Google are **not** in place: BR-16 has unit coverage, BR-17 has none.
- Why sites present CAPTCHA inside OpenBots cannot be established from the code: the browser sends
  the Electron/Chromium user agent of its own version and uses a real persistent partition, so the
  observable differences are the embedded view and repeated navigation. No experiment was run
  against Google to attribute the cause.

## 9. Automated test results

| Command | Result | Notes |
| --- | --- | --- |
| `bun test src/browser` (gui-extensions) | **before:** 85 pass / 1 fail, exit 1 → **after:** **86 pass / 0 fail**, 0.28 s, exit 0 | F3 fixed |
| `bun test src/authentication-challenge.test.ts` (util) | **40 pass / 0 fail**, 67 ms, exit 0 | challenge detection |
| `bun run test:e2e:browser` (run A, before changes) | 52 pass, 1 skipped, **7 failed**, 3.3 min, exit 1 | 5 packaged (F6), F2, F5 |
| `… embedded-browser.spec.ts -g "back, forward and reload" --repeat-each=2` | before: 2 failed → after: **2 passed**, 4.8 s, exit 0 | F2 |
| `… popup.spec.ts -g "cannot load" --repeat-each=2` | **2 passed**, 4.5 s, exit 0 | F5 is order-dependent |
| `… acceptance.spec.ts --repeat-each=2` | 13 passed, **1 failed**, 36.6 s, exit 1 | F4 flaky |
| `bun run test:e2e:browser` (run B, after changes) | **53 pass**, 1 skipped, **6 failed**, 1.7 min, exit 1 | 5 × F6 + F4 |

Not run: `bun run check` (oxlint allocator failure on this host, WP-F04 P8), `bun run test:security`,
`bun run verify:local --all`, installer E2E, packaged browser suite (F6), any 50×/20× repetition
series (the popup and automation loops the brief asks for were not attempted, because the suites
that would carry them are not production-panel tests), macOS, CI (billing annotation).

## 10. Real desktop verification

**Not performed.** No screenshot or execution evidence from the real application is included,
because the only way to open the browser pane in the shipped app is through the extension host and
a real chat/tool call, and this pass did not build that path; the browser evidence that exists
(`doc/audit/screenshots/browser/*`) comes from the harness. Per §14 this means the package's
central requirement is unmet, and the browser was not visually verified in the production panel.

## 11. Security review (code-level, not penetration-tested)

- Page content is passed to the model as text/snapshot with refs; the tool description itself
  states that page pixels and text are untrusted. No cookie or token value is placed in model
  context, and `security.ts` redacts credentials from tool output.
- Sensitive operations require approval bound to `operation@origin`; an approval for one site does
  not cover another, and `about:blank` asks every time.
- Cross-chat access is denied by identity: *another chat cannot look up this chat's tab* and
  *a card for a missing or unauthorized tab presents nothing* pass on the harness, and
  `pane-embed.test.ts` denies wrong window/session/tab.
- Popups inherit the opener's partition, so a popup never sees another profile's cookies.
- Downloads are confined to a validated destination root; uploads are restricted to approved files
  and require approval.
- Nothing in this pass tested malicious-instruction resistance end to end (BR-23); the policy and
  permission units pass, the behavioural claim is unverified.

## 12. Platform status

| Platform | Status |
| --- | --- |
| Windows 11 (this host) | Harness suites run; production panel, packaged browser and 50×/20× loops **not** run |
| macOS | **Not tested.** No host, nothing claimed |

## 13. Remaining blockers

1. **Production-panel verification (F1).** Needs an E2E that launches the real app, opens the pane
   through the extension surface, and drives it — the harness must construct `createBrowserPane`
   instead of a copy. This is the largest remaining item and the reason the package is not accepted.
2. **Real identity providers.** No Google, Microsoft, Okta or corporate SAML accounts were
   available; BR-12/13/14/15 are blocked, and mocked authentication would not count.
3. **Packaged browser (BR-26).** Requires the F04 packaging sequence, which itself depends on the
   unmerged registration-name fix.
4. **Flaky input path (F4) and order-dependent popup (F5).** Need diagnosis before the loops in §14
   could mean anything.
5. **Toolchain** (F7, oxlint, `lint:changed`), CI billing (F04 D20).

## 14. BR matrix

| ID | Scenario | Status |
| --- | --- | --- |
| BR-01 | Open browser in production workspace | **Not verified** (F1) |
| BR-02 | Open multiple browser tabs | Harness pass — *two tabs in one chat show their own pages* |
| BR-03 | Website-generated popup | Harness pass — *an approved window.open opens a managed popup with browser chrome* |
| BR-04 | Nested popup | Harness pass — *closing the parent cleans up the popups it owns* |
| BR-05 | Popup with authentication redirect | Harness pass — *an OAuth popup keeps the opener's session* |
| BR-06 | Popup closure and opener restoration | Harness pass — popup close/cleanup scenarios |
| BR-07 | Automation in newly opened tab | Harness pass — *an opened tab's card joins the cards that act on that tab* |
| BR-08 | Concurrent automation across authorized tabs | **Not verified** (queue unit only) |
| BR-09 | Tab switching during automation | **Not verified** |
| BR-10 | Browser resize and collapse | Harness pass — *the page follows a window resize*, *expanding the card grows the page* |
| BR-11 | Browser session restoration | Harness pass — *leaving the chat keeps the page and returning shows it again*; restore units |
| BR-12 | Google authentication | **Blocked** — no account |
| BR-13 | Microsoft authentication | **Blocked** — no account |
| BR-14 | Corporate SSO | **Blocked** — no tenant |
| BR-15 | MFA human intervention | Detection units only; **not verified** |
| BR-16 | CAPTCHA detection and pause | Unit pass (40/40); no E2E — **not verified at app level** |
| BR-17 | CAPTCHA completion and resume | **Not verified** |
| BR-18 | Expired session recovery | **Not verified** |
| BR-19 | External browser authentication callback | **Not verified** |
| BR-20 | Automation cancellation | **Not verified** |
| BR-21 | Browser crash recovery | **Not verified** (unit-level only) |
| BR-22 | Unauthorized cross-project browser access | Harness pass + `pane-embed.test.ts` |
| BR-23 | Malicious webpage instructions | Policy units pass; behaviour **not verified** |
| BR-24 | File upload and download permissions | Permission/file units pass; end-to-end **not verified** |
| BR-25 | Browser operation after application restart | Restore units only; **not verified** |
| BR-26 | Windows packaged browser | **Not run** (F6) |
| BR-27 | macOS packaged browser | **Not run** — no host |
| BR-28 | Removed-project authorization revocation | **Not verified** |

## 15. Release readiness decision

**Not ready.** Of the eleven acceptance criteria in §16, none can be signed off from this pass:
two test defects were fixed and a unit suite was repaired, but production-panel behaviour,
authentication against real providers, CAPTCHA/MFA intervention in the app, packaged browser
behaviour and the mandated repetition runs are all unverified. The highest-value next step is F1 —
point the browser E2E at `createBrowserPane` and the shipped `panel.tsx` — because every remaining
claim depends on the suite exercising the code that ships.

Companion: `doc/fix/browser-automation-authentication/DEFECT-TRACKER.md` and the appended section in
`doc/p0/CONSOLIDATED-DEFECT-TRACKER.md`.

---

# WP-R05 — production browser, popups and authentication stabilization

Base `origin/main@e8211fdf`, branch `fix/OB-browser-auth`, worktree `.worktrees/OB-browser-auth`, host Windows
10.0.26300 x64 (Bun 1.4.4). This pass changed **no product code**: it re-ran the browser suites on current `main`,
reconciled the reported 53/6/1 result, and recorded what is proven and what is not.

## 16. Results

| Suite | Command | Exit | Result |
| --- | --- | --- | --- |
| Browser E2E, non-packaged | `packages/desktop`: `bun run e2e/browser/build.ts && bun ../../node_modules/@playwright/test/cli.js test --config e2e/browser/playwright.config.ts --grep-invert "packaged\|installer"` | 0 | **54 passed, 0 failed**, 1.4 min |
| Browser E2E, packaged | same, `--grep "packaged\|installer"` | 1 | 0 passed, **6 failed** — `openbots-cli.exe` ENOENT |
| Pane/browser units | `packages/gui-extensions`: `bun test src/browser` | 0 | **86 pass, 0 fail**, 585 ms |
| Browser plugin units | `packages/plugin-browser`: `bun test test` | 0 | **91 pass, 0 fail**, 357 ms |
| Challenge detection | `packages/util`: `bun test src/authentication-challenge.test.ts` | 0 | **40 pass, 0 fail**, 11 ms |

Reconciliation: the reported **53 passed / 6 failed / 1 skipped** becomes **54 passed / 0 failed / 0 skipped** for
non-packaged scenarios, and **6 failed** for packaged ones that never reach browser code because
`packages/desktop/dist/win-unpacked/resources/openbots-cli.exe` does not exist. The two previously flaky cases (typing +
Enter; popup error/retry inside a full suite) passed in the full run — one clean run is not a stability claim.

## 17. Coverage boundary (unchanged)

The E2E drives the real page engine (`chromium.ts` → `createBrowserPage`) and the real popup manager
(`popup.ts` → `createBrowserPopups`), but not `pane.ts` (`createBrowserPane`), `panel.tsx`, `ipc.ts`, `restore.ts` or
`history.ts`; the harness keeps its own session map, layout and `harness-` partitions. F1 therefore remains open.

## 18. Documents in this pass

`PRODUCTION-BROWSER-VERIFICATION.md`, `POPUP-LIFECYCLE.md`, `AUTHENTICATION-MATRIX.md`, `BROWSER-SECURITY.md`,
`AUTOMATION-VERIFICATION.md`, `SESSION-PERSISTENCE.md`, `PACKAGED-BROWSER-REPORT.md`, `STRESS-TEST-REPORT.md`,
`READINESS.md`, plus the BR table appended to `DEFECT-TRACKER.md` and the raw logs in `evidence/.audit-r05-*.log`.

## 19. Verdict

**PARTIALLY VERIFIED.** Navigation, the page engine, the popup manager and unit-level security and isolation are verified
on Windows. The production pane/panel/IPC layer, packaged browser, real identity providers, CAPTCHA continuation,
automation cancellation, stress repetitions, macOS and Linux are not verified.
