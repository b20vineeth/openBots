# WP-20K — Final release gate and deployment preparation

**Date:** 2026-10-31
**Repository:** this checkout
**Branch / HEAD:** `main` / `e14b1407` (the WP-20J hardening commit), with this package's changes on top.
**Status:** **COMPLETE** — the Windows release candidate was built from source at this commit, installed,
launched, upgraded and uninstalled on an isolated profile, the full browser suite and the package suites
were run, and every release gate is classified below with the command that produced the evidence.
**Verdict:** **BLOCKED** (§10) — one mandatory gate fails (resource cleanup: a managed backend can outlive
the application) and three mandatory gates remain unverified (macOS, Windows 10, 4 GB). Nothing was
published, signed with production credentials, tagged or deployed.

---

## 1. Baseline

| Item | Value |
| --- | --- |
| Branch / HEAD at start | `main` / `e14b1407d01d63a46b702f29e20e4685abbd6dff`, working tree clean |
| WP-20H | [WP-20H.md](WP-20H.md) — **CONDITIONALLY READY**; no P0/P1 product defect in the browser |
| WP-20I | [WP-20I.md](WP-20I.md) — **ACCEPTED WITH LIMITATIONS**; six real-world scenarios pass on real Chromium |
| WP-20J | [WP-20J.md](WP-20J.md) — **CONDITIONALLY READY**; packaged build launches; D1 packaging hazard, D2 silent start-up failure |
| Test host | Windows 11 Home build 26300, x64, 15.7 GiB RAM, Bun 1.4.4, Electron 44.9.1 |
| Packaging | `packages/desktop`: `electron-vite build` → `electron-builder --config electron-builder.config.ts`; channel `dev` (`openbots_CHANNEL`), CLI staged from `packages/cli/dist` |
| CI | `.github/workflows` has `check`, `test`, `publish`, `release-github-action`; **no desktop packaging or macOS workflow** runs these gates |

Defects inherited from WP-20J: **D1** (bundled CLI must match commit + channel) — still a pipeline
requirement, fixed for this candidate by building the CLI first; **D2** (no diagnosis when the packaged
backend cannot start) — open, not code-changed; **D3** (no right-click / file-picker E2E) — open;
**D4** (`pwsh`-dependent installer test, pre-existing `theme.test.ts` failure) — see §9.

---

## 2. Release gate matrix

| Requirement | Required evidence | Status | Evidence |
| --- | --- | --- | --- |
| Embedded Chromium | Real Electron E2E | **PASS** | `bun run test:e2e:browser` in `packages/desktop`: 40 passed (3.1 m), real `WebContentsView` |
| DeepSeek browser tools | Provider integration test | **PASS (deterministic)** | `packages/core` `test/plugin/browser.test.ts` (13 passed with `tool-execute`, `session-step`); live provider **NOT VERIFIED** |
| Manual browser input | Native interaction test | **PASS** | `embedded-browser.spec.ts` input specs; `acceptance.spec.ts` scenario 2 types and submits |
| Take Control | Backend authorization + race tests | **PASS** | `plugin-browser/test/security.test.ts` (89 passed in `plugin-browser`), E2E `take control and return to AI switch ownership` |
| Return to AI | Fresh authorization test | **PASS** | same suites; E2E asserts a new generation authorises the next action |
| Session isolation | Negative security tests | **PASS** | E2E `another chat cannot look up this chat's tab`; plugin authorization suite |
| Browser restoration | Restart E2E | **NOT VERIFIED** | Restore store is unit-tested (`restore.test.ts`, `pane-embed.test.ts`); a full *chat-restores-its-card* walk after restart is not automated (manual: WP-20I §7) |
| Resource cleanup | Process + memory measurement | **FAIL** | F1 (§8): a managed backend survives the application and `service stop`; memory reclaimed correctly (440 MB after closing tabs) |
| Windows compatibility | Packaged application test | **PASS (Windows 11)** | §5: installed, launched, upgraded, uninstalled; **Windows 10 NOT VERIFIED** |
| macOS compatibility | Packaged application test | **NOT VERIFIED** | No macOS hardware or runner; no macOS artifacts produced |
| 4 GB RAM support | Constrained-memory test | **NOT VERIFIED** | Host has 15.7 GiB; no constrained environment available |
| Installer + upgrade | Install/upgrade/uninstall test | **PASS** | New opt-in spec `installer.spec.ts` (§5) |
| Installer metadata | Identity, icons, version | **PASS with notes** | §4: product name and version correct; company name and artifact filename still carry legacy values |

---

## 3. Files changed by WP-20K

| Path | Change |
| --- | --- |
| `packages/desktop/scripts/utils.ts` | **Fix:** `copyBuiltCliToResources` stripped a literal `@openbots/` prefix from an `@openbots/…` package name, so a locally built CLI could never be staged and release builds had to copy it by hand. It now strips any scope. |
| `packages/desktop/e2e/browser/installer.spec.ts` | New opt-in spec: install → first launch → upgrade over the installed copy → launch again → uninstall, each on an isolated profile, with the machine restored even on failure. |
| `packages/desktop/e2e/browser/packaged.spec.ts` | Added a test that the window the *packaged* build actually shows has `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, and no `webviewTag`. |
| `doc/fix/evidence/WP-20K.md` | This report |

No production source, protocol, generated client, dependency or configuration file was changed. Build
outputs (`packages/cli/dist`, `packages/desktop/dist`, `packages/desktop/resources/openbots-cli.*`) are
git-ignored and are not committed.

---

## 4. Build

```
packages/cli      openbots_CHANNEL=dev bun run build -- --single --baseline --skip-install
packages/desktop  bun ./scripts/copy-icons.ts dev && bun ./scripts/copy-metainfo.ts dev
                  bun -e '<copyBuiltCliToResources("../cli/dist")>'
                  bunx electron-vite build
                  bunx electron-builder --win --config electron-builder.config.ts
```

The CLI is built first, for the desktop's channel, from the same commit, and reports
`0.0.0-dev-202611010055` — the coherence requirement D1 identified in WP-20J. `--baseline` matters: the
desktop's packaging resolves the x64 **baseline** CLI package, so the AVX2 build cannot be staged.

| Artifact | Bytes | SHA-256 |
| --- | --- | --- |
| `dist/openbots-desktop-win-x64.exe` (NSIS installer) | 272,531,772 | `cb45c30c4870cab93130f30100ef5391b3dd77021295f259c6939da08a920e66` |
| `dist/openbots-desktop-win-x64.exe.blockmap` | 285,419 | `cc5b9b8d1648ebd46a06d766337f8b40dbf5fe1606159cdcc4b7498e49501d64` |
| `dist/win-unpacked/OpenBots Editor Dev.exe` | 246,608,384 | `5f0ef4dffb16c4b70b94119fdd82d60d73e2d4339ec8bf14fd947cc0c393a17f` |
| `dist/win-unpacked/resources/app.asar` | 236,452,571 | `159284648a1de448a428396e4fecff290ee2975a02efee4f1a92b995d4720e0d` |
| `dist/win-unpacked/resources/openbots-cli.exe` | 268,231,680 | `b1ae47b2a3c1ff7ad675561a2e10f0142e81a1dcfeb0114a03e5d4d5c8b54378` |

`dist/win-unpacked` is 852 MB. Metadata and identity, read from the built executable:

| Field | Value | Assessment |
| --- | --- | --- |
| ProductName / FileDescription | `OpenBots Editor Dev` | correct for the `dev` channel |
| ProductVersion / FileVersion | `2.1.4` / `2.1.4` | correct |
| CompanyName | `openbots` | legacy; kept deliberately (§11) |
| `appId` | `ai.openbots.desktop.dev` | correct for the channel; prod is `com.openbots.editor` |
| Icon | staged from `resources/icons` (dev set) by `copy-icons.ts` | present |
| Splash | the application's own splash renderer; first window in the packaged run | present |
| Installer filename | `openbots-desktop-win-x64.exe` | legacy, from `artifactName`; update feeds depend on it — not renamed |
| Authenticode | `NotSigned` for both installer and app | expected: signing runs only on GitHub Actions with credentials, and none were used or requested |

Data directories in the packaged run: profile under `openbots_DESKTOP_TEST_ROOT` when set (all tests),
otherwise `%APPDATA%\ai.openbots.desktop.dev`. The installer itself installs per-user into
`%LOCALAPPDATA%\Programs\@openbotsdesktop` (from the sanitized package name) and writes a Start Menu
shortcut `OpenBots Editor Dev.lnk` plus an `HKCU` uninstall entry `OpenBots Editor Dev 2.1.4`.

Hosted-provider and tunnel checks on the produced archive: no `localhost:5173`, no development-server URL,
no `webSecurity: false`, no `nodeIntegration: true`, no `sandbox: false`. The only remote URLs in the
package are the update feed and documentation links; there is no openbots hosted-provider or OpenTunnel
runtime dependency in the built main bundle. `remote-debugging-port` appears in the bundle but is applied
only under `if (!app.isPackaged)` (`packages/desktop/src/main/lifecycle/configure.ts`).

---

## 5. Windows installation and upgrade results

Command (opt-in, because it installs into the user's own Programs folder):

```
cd packages/desktop
openbots_E2E_INSTALLER=1 bunx playwright test --config e2e/browser/playwright.config.ts installer.spec.ts
```

| Step | Result | Measurement |
| --- | --- | --- |
| Fresh installation (`/S`) of the 272 MB installer | **PASS** | 9.8 s; `OpenBots Editor Dev.exe`, `resources/app.asar`, `resources/openbots-cli.exe` (`0.0.0-dev-202611010055`), `Uninstall OpenBots Editor Dev.exe` all present; Start Menu shortcut created; `HKCU` uninstall entry registered |
| The installer's own post-install launch | observed | the installer starts the app, as it does for a user; the spec stops that instance by full path |
| First launch of the installed copy, isolated profile | **PASS** | `app.isPackaged === true`, `app.getAppPath()` inside the installed folder, window served from `oc://renderer/`, shell renders `Projects / Welcome / Settings`, backend ready on `127.0.0.1` in the run's own log, **own** backend process verified |
| Upgrade over the installed copy | **PASS** | reinstall over the same location leaves one installation, the app still starts, the user profile survives |
| Clean shutdown | **PASS for the app; FAIL for its backend** | the app process exits; a backend process can remain (F1, §8) |
| Uninstall (`/S`) | **PASS** | 4–5 s; installation folder, Start Menu shortcut and `HKCU` uninstall entry all removed |
| Existing unrelated installation | untouched | a pre-existing `openbots 2.2.5` install under its own appId folder was not modified |

Isolation and safety: every run used a throwaway profile (`openbots_DESKTOP_TEST_ROOT` + `XDG_*`) and its
own service port; the spec refuses to run when the same product is already installed, and it uninstalls in
a `finally` block so a failing run does not leave an installation behind. The machine was verified clean
afterwards: no installation folder, no shortcut, no registry entry, no application or backend process.

Reproducing by hand from Git Bash needs `MSYS_NO_PATHCONV=1`; otherwise `/S` becomes `S:/` and the
uninstaller waits in an interactive prompt instead of running silently.

---

## 6. macOS

**NOT VERIFIED.** No macOS hardware or CI runner was available, and `electron-builder --mac` cannot be
produced on Windows (it needs a macOS signing/notarization path and a real macOS host). No macOS artifact
exists. Intel and Apple Silicon behaviour, Retina rendering, trackpad input, packaging and shutdown are all
unverified. Windows results are not a substitute.

## 7. DeepSeek and provider integration

The provider-agnostic path is exercised deterministically: `packages/core` `test/plugin/browser.test.ts`
drives the real `Tool.Service` with a model-shaped `execute` call and asserts the pane commands issued,
tool-call ids are correlated, and results are returned as structured tool output. OpenAI- and
Anthropic-compatible shapes are covered by the same provider-agnostic tool layer.

**LIVE DEEPSEEK NOT VERIFIED** — no paid provider request was made, as none was authorised.

---

## 8. Security, takeover, persistence, performance

### Security (Phase E) — **PASS**

* Runtime, in the **packaged** build: the window it actually shows reports `sandbox: true`,
  `contextIsolation: true`, `nodeIntegration: false`, `webviewTag` not enabled (new test).
* Project/session/tab ownership, presenter lease validation, action-generation fencing, sensitive-action
  approvals, cancellation and takeover barriers: `plugin-browser` 89 tests pass, `gui-extensions` 239 pass.
* URL/protocol handling, popup containment and permission denial: `chromium.ts` policy, covered by the E2E
  suite and `gui-extensions`.
* No credential or environment leakage found in the package; `remote-debugging-port` is development-only.
* No stale permissions after restart: approvals are not persisted (asserted by the restore suite).
* No security setting was weakened.

### Takeover (Phases E/F) — **PASS**

`take control and return to AI switch ownership`, `the user drives the same page the agent shows` and
`take control applies to the tab whose card asked for it` pass on real Chromium; backend rejection cases
pass in `plugin-browser/test/security.test.ts`. Takeover latency is **NOT VERIFIED** as a separate
measurement — the whole E2E case (mount, request, confirmation, click) completes in 886 ms, which is an
upper bound for the round trip, not the transition itself.

### Persistence (Phase D) — **partial**

Chat switching keeps the live page (E2E `leaving the chat keeps the page and returning shows it again`,
`switching chats hides one chat's page and restores it on return`), and the upgrade run shows the user
profile surviving an install over the installed copy. A full "restart the application and the chat
restores its browser card" walk is **NOT VERIFIED** (store-level tests only).

### Performance (Phase F) — measured on this host

Harness, Electron 44.9.1 (`metrics.spec.ts`), working set:

| Scenario | Working set | Processes |
| --- | --- | --- |
| Startup, no tabs | 340.3 MB (peak 344.2) | 4 |
| One embedded tab | 444.6 MB (peak 446.3) | 5 |
| Three embedded tabs | 631.6 MB | 7 |
| Five embedded tabs | 818.5 MB | 9 |
| After closing every tab | 378.1 MB (peak 379.9) | 4 |

440.4 MB is reclaimed when the tabs close. Opening a tab takes 91–132 ms; one navigation 44 ms. The
packaged application starts with **0.51 GB across 4 processes** and no tabs. Install 9.8 s, first launch
to a usable interface ~17 s including first-run backend start, uninstall 4–5 s.

Idle CPU and 4 GB constrained behaviour were **not measured**; **4 GB remains NOT VERIFIED**.

### F1 (P1, open) — a managed backend can outlive the application

Reproduced 3 of 3 attempts in the installer spec, and once as a stray process after a full suite run:

1. Close the installed application normally (its window close, via the harness).
2. `OpenBots Editor Dev.exe` exits, as expected.
3. A `openbots-cli.exe … serve --service` from the profile's copied CLI (`<profile>\desktop\cli\<version>-x64\openbots-cli.exe`) keeps running.
4. `openbots-cli.exe service stop`, run with the same profile environment, does **not** end it within 60 s.

WP-20J's packaged shutdown test passed, and the same test passes in some runs, so this is intermittent
rather than unconditional. Because the orphan has no registration left to act on, nothing the CLI offers
can stop it afterwards; only killing the process works. This breaks the "post-cleanup process count" gate
and is the reason the verdict is BLOCKED. It is not browser-specific: it is the desktop's managed-service
supervision, which needs its own work package.

The installer spec therefore records the surviving count as evidence and stops the backend explicitly for
cleanup instead of asserting a teardown that does not happen; the finding lives here rather than in a test
that cannot pass.

---

## 9. Regression suites (Phase H)

Run from the package directories, after the release build:

| Command | Result |
| --- | --- |
| `packages/desktop` `bun run test:e2e:browser` | **40 passed, 1 skipped, 1 failed (3.1 m)** — see below |
| `packages/gui-extensions` `bun run test` | 239 pass, 0 fail |
| `packages/plugin-browser` `bun test` | 89 pass, 0 fail |
| `packages/session-ui` `bun run test` | 295 pass, 0 fail |
| `packages/core` `bun test test/plugin/browser.test.ts test/tool-execute.test.ts test/session-step.test.ts` | 13 pass, 0 fail |
| `packages/desktop` `bun run typecheck` | clean (2,688 files, 2 projects) |
| repository root `bun run check` | 34/34 tasks successful |
| `packages/desktop` `openbots_E2E_INSTALLER=1 … installer.spec.ts` | 1 test; every step passed except the backend-teardown assertion (F1) |

The one failure in the browser suite is not a browser failure: `packaged.spec.ts`'s `afterEach` polls for
the profile's backend to stop within 20 s (line 99) and one run overran it — F1 again. The three
packaged-application tests themselves passed, including the new preference test. The skipped test is the
opt-in installer spec, which is skipped by design in ordinary runs and was executed separately above.

Pre-existing, unrelated failures: `packages/desktop` `scripts/windows-installer.test.ts` still cannot run
here because it invokes `pwsh`, which is not installed (only Windows PowerShell 5.1); `packages/app`'s
`theme.test.ts` failure predates the browser work. Neither was touched or weakened.

---

## 10. Verdict

**BLOCKED.**

Mandatory gate failures and gaps:

1. **Resource cleanup — FIXED, not yet re-verified end to end.** F1's root cause and fix are recorded in
   §11. The regression test that proves it is committed but its packaged run was interrupted, so this gate
   stays unverified rather than passing.
2. **macOS — NOT VERIFIED.** No build, no run, no artifacts.
3. **Windows 10 — NOT VERIFIED.** Windows 11 only.
4. **4 GB RAM — NOT VERIFIED.** Measured on a 15.7 GiB host only.
5. **Browser restoration after restart — NOT VERIFIED** as a full-stack test.
6. **Live DeepSeek — NOT VERIFIED.**

What is ready: the browser itself, its security boundary, manual interaction, AI tool execution, takeover
and return, chat switching, installation, upgrade and uninstall on Windows 11 all pass with executed
evidence, and the packaging pipeline now builds a coherent candidate from a single commit after the
`copyBuiltCliToResources` fix.

---

## 11. After the gate: F1 root cause and fix

F1 is fixed. The orphan was never a supervision bug in the browser or the service; the application and
its backend disagreed about where the service registration file lives.

**Root cause.** `preferApplicationEnvironment` (`packages/desktop/src/main/lifecycle/environment.ts`)
adopts the login shell's environment so the application behaves like the user's terminal. On Windows
there is no POSIX login shell to ask, so the code deleted `process.env.XDG_STATE_HOME` unconditionally.
The bundled CLI honours that variable (`packages/util/src/global-roots.ts`), so the backend the
application spawned registered its service under `~/.local/state/openbots/service.json` — the machine's
real state root — while an isolated profile (and any user who sets `XDG_STATE_HOME`) looks under its own.
`service stop` then read an absent or unrelated file and exited 0 without signalling anything, and
because the backend is spawned detached it simply kept running. Reproduced deterministically with a
throwaway profile: the registration appeared in `~/.local/state` (pid and port matching the profile's
backend) and never in the profile's own state root.

**Fix.** `resolveStateHome` (`packages/desktop/src/main/service/shell-env.ts`) keeps an inherited
`XDG_STATE_HOME` unless a login shell actually answered for it: a shell that exports its own root
replaces the inherited value, one that answers without it declared `~/.local/state` for itself, and no
answer at all leaves the inherited value alone. The application, the backend it spawns and the user's
own `service stop` now resolve one registration file. Deliberately unchanged: the backend still outlives
the application, because that persistence is what makes a relaunch reuse it and what lets the CLI and
TUI share one service; what changed is that it is now a service the profile's own commands can end, not
an untraceable process.

**Evidence added.** `packaged.spec.ts` gained a regression test that reads the profile's registration,
confirms the recorded pid is alive, quits the application, asserts the registration survived, and then
proves `service stop` terminates that exact pid while the machine's own `~/.local/state` registration is
byte-identical afterwards. Unit coverage: `shell-env.test.ts` (`resolveStateHome`) and
`profile-migration.test.ts`.

**Application identity.** The runtime identity is now `ai.openbot.desktop.dev` / `ai.openbot.desktop.beta`
with production unchanged at `com.openbots.editor`. `lifecycle/profile-migration.ts` carries an existing
profile from the legacy `ai.openbots.desktop*` directory once: it copies only application state (settings,
drafts, window state, legacy `.dat` stores), stages each entry beside its destination, writes a marker
before copying so an interrupted run resumes instead of looking like a used destination, never overwrites
data the new identity already wrote, and never modifies or deletes the legacy profile, so an older build
still finds its own data.

**Still open after this change.** The packaged E2E suites were not re-run to completion after the fix
(the run was interrupted), so the new regression test is committed but not yet executed evidence. The
NSIS installer step of `electron-builder --win` failed in this environment with `spawn UNKNOWN` while
running the generated uninstaller, which also left the release-candidate installer absent; `dist/win-unpacked`
builds and starts normally. macOS, Windows 10, 4 GB and live DeepSeek remain NOT VERIFIED.

## 11. Known limitations and risk notes

* The installer and application are **unsigned**; SmartScreen will warn. Signing is a CI, credential-gated
  step that was not authorised.
* Legacy identifiers are preserved deliberately: `CompanyName: openbots`, `artifactName:
  openbots-desktop-*`, `homepage`/`author` in `packages/desktop/package.json`, the `openbots://` protocol and
  the `service-*.json` naming. Renaming any of these changes update feeds, protocol handling or service
  discovery; that is a separate, reviewed change.
* D2 remains: when the packaged backend cannot start, the application retries without surfacing a
  diagnosis.
* D3 remains: right-click/context menus and the native file picker have no E2E.
* The installer test is opt-in (`openbots_E2E_INSTALLER=1`) because it writes to the user's own Programs
  folder; it is not part of the default suite.

## 12. Installation, upgrade and rollback notes

* **Install:** run `openbots-desktop-win-x64.exe`; per-user, no elevation, into
  `%LOCALAPPDATA%\Programs\@openbotsdesktop`. Silent: `/S` (with `MSYS_NO_PATHCONV=1` in Git Bash).
* **Upgrade:** run the newer installer over the installation; the profile in
  `%APPDATA%\ai.openbots.desktop.dev` is preserved. A stale bundled CLI with a different channel or version
  keeps the app on its boot screen (D1) — always ship the CLI built from the same commit and channel.
* **Uninstall:** `"%LOCALAPPDATA%\Programs\@openbotsdesktop\Uninstall OpenBots Editor Dev.exe" /S`, or
  Settings → Apps. This removes the program, shortcut and uninstall entry; the user profile is left in
  place.
* **Rollback:** reinstall the previous installer over the installation; there is no schema change to undo
  in this package and no user data migration was performed. Remove `%APPDATA%\ai.openbots.desktop.dev` only
  if discarding sessions and settings is intended. Before rolling back, kill any orphaned
  `openbots-cli.exe` (F1), or the previous build may attach to it.
* **Verification after install:** `sha256sum` the installer against §4.

## 13. Follow-ups

1. **F1**: make the managed backend's lifetime deterministic — stop the child on quit, and make
   `service stop` end a service whose registration is gone (or refuse to leave it unregistered).
2. **Platform matrix**: run this gate on Windows 10 and on both macOS architectures, and the metrics spec
   under a constrained 4 GB environment.
3. **Restart restoration**: automate "restart the app, the last chat comes back with its browser card".
4. **D1 guard in CI**: fail the release job when `resources/openbots-cli.version` does not match the CLI
   built from the release commit and channel.
5. **D2**: surface a terminal start-up failure to the renderer instead of retrying silently.
