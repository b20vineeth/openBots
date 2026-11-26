# WP-R00 — Verification Report (stability closure, 2026-11-25)

Supersedes the first pass of this document. The first pass recorded a partly wrong diagnosis (an `EPERM` on the
Electron profile as the cause of the scheduler failure) and cancelled itself on `verify:local --all`, so it left
every stage after the unit tests unmeasured. This pass re-ran the outstanding work, corrected the diagnosis, fixed
three defects, and measured every stage it could reach on this host.

- Repository: `D:/app/proj/openbots-dev`, remote `https://github.com/b20vineeth/openBots.git`
- Branch: `fix/OB-wp-r00-stability-closure`, created from `origin/main` `8e73db49`
- Platform: Windows 11 x64, Bun 1.4.4, Node v24.14.1, PowerShell 5.1 only
- macOS: **NOT TESTED** — no macOS host is available to this session
- Raw logs: `.audit/wp-r00/` (gitignored)

## 1. Repository and PR state

| Item | Value |
| --- | --- |
| `origin/main` | `8e73db49` (`Merge pull request #196 …`) |
| Previous work branch | `fix/OB-repository-baseline-reconciliation` at `5a2033b7` |
| Relationship | `5a2033b7` is an ancestor of `8e73db49`; PR #196 is **merged** |
| This pass | new branch `fix/OB-wp-r00-stability-closure` from `origin/main` |

PR #196 could not be extended because it was already merged, so this pass delivers its corrections through a new
branch and PR against `main`. No work was committed to `main`, nothing was force-pushed, and the previous branch
was left untouched.

Preserved as required: the 97 registered sibling worktrees under `.w/`, every database and user profile outside
the task's own temporary directories, and all pre-existing uncommitted evidence under `doc/audit/` and `doc/fix/`.

## 2. Stale processes and temporary artifacts

Three orphaned `openbots-cli.exe` processes were found with images inside `%TEMP%\openbots-settings-e2e-*` and dead
parents; they were stopped by PID. All `openbots-settings-e2e-*` profiles (6) were removed, and 47 stale
`%TEMP%` directories (582 MB) were removed with `.audit/wp-r00/clean-temp.ps1`. A verify:local run left over from
the previous audit was still alive (PIDs 11856/13876) and held `127.0.0.1:3000` with `e2e/utils/serve.ts`, which
made this pass's app E2E stage fail with *"http://127.0.0.1:3000 is already used"*; that tree was stopped by PID
and the stage re-ran. No process outside this task was touched, and no branch, worktree or user file was deleted.

`bun run doctor` reports 436 remaining `%TEMP%\openbots-*` directories (WARN). They are left in place: they are
test debris from earlier sessions, not task-owned, and removing them is an owner decision.

## 3. The two unit-test failures

| Test | Result | Cause |
| --- | --- | --- |
| `packages/desktop/electron.vite.config.test.ts` | **2 pass, 0 fail** | The failure seen in the audit came from the audit's own broken worktree edit; the branch fix is correct. |
| `packages/desktop/scripts/windows-installer.test.ts` | **0 pass, 1 fail** — `error: Executable not found in $PATH: "pwsh"` | PowerShell 7 is not installed on this host; the test deliberately requires `pwsh` for `Get-Acl` SDDL. Environmental. |

Neither was weakened or skipped. The installer test remains red on this host and green wherever `pwsh` exists.

## 4. D-WP-R00-12 — compiled service could not discover a created plugin (RESOLVED)

**Root cause: the smoke test wrote the plugin to a directory that no configuration discovery root reads.**

`script/service-smoke.ts` created its plugin at `<root>/.openbots/plugins/smoke.ts` while pointing the fixture's
global configuration at `$XDG_CONFIG_HOME/openbots` (`<root>/config/openbots`). Plugin discovery loads plugins
from the configuration directories it reads (`.openbots/skills`, `config/openbots/plugins`, …), so a file under
`<root>/.openbots/plugins` is in no discovery root at all: the service was healthy, the watcher was healthy, and
the smoke could only ever time out.

Evidence (`.audit/wp-r00/plugin-discovery-probe.ts`, one service profile per scenario, `plugin.list` polled for 20 s):

| Plugin placed at | Discovered? |
| --- | --- |
| `<root>/.openbots/plugins/smoke.ts`, before startup | **no** (0 → 100 plugins, no `smoke`) |
| `<root>/.openbots/plugins/smoke.ts`, created after startup | **no** |
| `<root>/config/openbots/plugins/smoke.ts`, before startup | **yes** in 2.5 s |
| `<root>/config/openbots/plugins/smoke.ts`, created after startup | **yes** in 2.2 s |

The last row also clears the product of the second suspicion: a plugin created while the service runs *is* picked
up, so reloading works and no product defect exists here.

**Correction** (`packages/cli/script/service-smoke.ts`): create the plugin under `<root>/config/openbots/plugins`
with a comment that records why that is the discovery root. A second, independent defect surfaced behind it:

**Root cause 2: the teardown relied on `fs.rm` retry options that this runtime does not honour.** After the
functional assertions pass, Windows still holds the directory the 263 MB service ran from; no OpenBots process
survives (verified), and the directory is removable by hand about ten seconds later. `fs.rm` was called with
`maxRetries: 60, retryDelay: 250` and still failed immediately, so the retry never happened. The wait is now an
explicit bounded loop (`removeProfile`, 30 s deadline, 250 ms interval) that rethrows the last error when the
deadline passes — the same shape as the Electron fixture's profile release. This is a real fix of a real cause,
not a timeout increase: the operation is retried, and the failure still fails when the directory is genuinely
stuck.

Result: `bun run script/service-smoke.ts` → **exit 0** (`.audit/wp-r00/cli-smoke-5.log`).

## 5. Electron test-profile isolation and the scheduler E2E failure (RESOLVED)

**Root cause: a stale bundled dev sidecar, not `EPERM`, ACLs or memory.**

`packages/desktop/src/main/service/desktop-cli.ts` prefers `resources/openbots-cli-dev.exe` when the app runs
isolated. That vendored binary is a Nov-17 build (`0.0.0-phase-1-verification-202611131931`) whose `openbots_VERSION`
and `openbots_CHANNEL` are baked in at compile time; it ignores the runtime values the fixture sets, and it writes
its registration to the legacy `state/opencode/service-phase-1-verification.json`. The fixture pins
`openbots_CHANNEL=local` and waits for `openbots/service-local.json`, so the app waited the full 120 s timeout
(`packages/client/src/service-timing.ts`) and showed *"Timed out waiting for the background service to start"*.
The `EPERM` in the first-pass audit was downstream: `stopApplication` threw first, so the service was never
stopped and `removeProfile` / `rmSync` failed on a still-locked profile.

**Correction** (`packages/desktop/e2e/support/backend.ts`, the single choke point every spec uses):

1. `resolveCli()` — a caller-provided CLI wins, else `openbots_DESKTOP_CLI_DEV`, else the checkout's
   `packages/cli`. The fixture always exports `openbots_DESKTOP_CLI_DEV` and passes `--openbots-cli-dev=` so the
   app can never fall back to the stale vendored binary.
2. Teardown owns the service: `close()` stops a service it started even when `stopApplication` throws (the error
   is rethrown after the stop), and `dispose()` releases the profile in a `finally`. That removes the lock that
   produced the `EPERM`.
3. Registration, fixture and port documents are parsed with `Schema.decodeUnknownOption` instead of hand-rolled
   narrowing, and the conditional empty-object spreads are gone, so the file is anti-slop clean.

Addressing this at the fixture instead of in the eleven spec files was deliberate: those specs contain ~243
pre-existing anti-slop findings, so touching them would fail `lint:changed` and mix an unrelated cleanup into a
verification pass. Their redundant `existsSync(bundledCli)` probes are now inert because the fixture rejects
`undefined` in favour of the checkout CLI.

Checks: `bunx oxlint` on the file → 0 warnings; `bun run typecheck` in `packages/desktop` → clean (2,880 files);
`bun run lint:changed origin/main` → `0 problem(s) in 0 of 1 changed files`.

## 6. Recovered scheduler E2E (PASS)

`bunx playwright test --config e2e/scheduler/playwright.config.ts` → **2/2 passed in 32.9 s**.

The run-state assertion observed the ticker actually claiming and executing a due schedule:

```
[scheduler-e2e] run=run_76359700… status=running slot=1795618035589 session=ses_decd30da6ffeXHzLQQ45I7P9vR error=none
```

and the fixture confirmed `stopped=true portReleased=true` on teardown. This is the first time the suite has
passed end to end; the previous failure was the stale sidecar above, not the scheduler.

## 7. Production Electron smoke suites (PASS, 29/29)

Run from `packages/desktop` against the production build (`bunx playwright test --config e2e/<suite>/playwright.config.ts`):

| Suite | Result | Duration |
| --- | --- | --- |
| scheduler | 2/2 | 32.9 s |
| lifecycle | 2/2 | 27.7 s |
| queue | 6/6 | 51.2 s |
| plan | 10/10 | 57.7 s |
| sandbox | 5/5 | 2.3 m |
| browser-app | 4/4 | 18.0 s |
| **total** | **29/29** | — |

Coverage these runs actually exercise on Windows: application startup to a visible titlebar, project
create/open/switch, conversation queue ordering with edit/remove/hold and restart restore, plan approval flow,
sandbox launcher confinement, browser automation through the bundled driver, and scheduler tick execution with
pause semantics. Screenshot capture is exercised by the scheduler suite's artifacts under
`doc/audit/screenshots/scheduler/20261125T144648Z-5a2033b/`.

Agent delegation is **not** covered by a production Electron scenario in this pass; it is covered only by the
server-side task-lifecycle and session suites in §8 (stage 6).

## 8. `bun run check` and `bun run verify:local --all --concurrency=1`

`bun run check` → **PASSED, 34/34 tasks** (33 cached, 1 executed).

`verify:local --all --concurrency=1` (`.audit/wp-r00/verify-local-2.log`) → **FAILED, 8 stages red**, none of them
a regression from this pass:

| Stage | Verdict | Cause |
| --- | --- | --- |
| 3 lint | PASSED | — |
| 4 typecheck-tsc | PASSED | — |
| 5 unit-tests | FAILED | `windows-installer.test.ts` needs `pwsh` (§3) |
| 6 integration (session, task-events, search-core) | PASSED | — |
| 7 security, isolation | PASSED | — |
| 8 cli-build | FAILED → **PASSED on re-run** | D-WP-R00-12 (§4); fixed, smoke exits 0 |
| 9 desktop-build, desktop-splash, desktop-vendor | PASSED | — |
| 10 e2e-app | FAILED | `127.0.0.1:3000` held by the previous audit's orphaned serve; re-run in §9 |
| 10 e2e-session-ui / e2e-app-components | FAILED | Storybook never served `/index.json` — same host contention window |
| 11 packaged-cli | FAILED | **Open defect D-WP-R00-15**: the CLI build graph contains `packages/simulation/src/frontend/png.…` — a Drive-only rendering input |
| 11 packaged-desktop | BLOCKED | no `packages/desktop/dist/win-unpacked/OpenBots.exe`; needs `bun run --cwd packages/desktop package:win` |
| 12 resource-cleanup | FAILED | `openbots-key-*`, `openbots-profile-*`, `openbots-mcp-output-*`, `openbots-preview-*`, `openbots-window-state-*` and three `openbots-service-smoke-*` profiles outlived the run (no processes, directories only) |
| node-build | BLOCKED | needs Node ≥ 26.4.0, host has v24.14.1 |
| sdk-package, client-generated, protocol-generated, workspace-libraries | SKIPPED | Linux-only in CI |

Two of the stage-12 leftovers were this pass's own probe and failed-smoke profiles and have been removed. The
remaining `openbots-key-*` / `openbots-profile-*` / `openbots-preview-*` directories are test-fixture debris
recorded as D-WP-R00-16.

## 9. App and component suites after freeing the host

The stale `e2e/utils/serve.ts` on port 3000 was stopped, and the three stage-10 groups were re-run
(`.audit/wp-r00/e2e-app-groups.log`):

| Group | Result | Cause |
| --- | --- | --- |
| `test:e2e:built` (549 tests) | **1 passed / 548 failed** in 15.4 m | **D-WP-R00-18** — 528 failures are `Unmocked API request: GET /api/experimental/migration/namespace`; the mock API lacks the route, its 404 is treated as unmatched, the route handler throws and every downstream assertion fails |
| `session-ui test:components` | FAILED (first attempt) → see below | **D-WP-R00-19** — `page.goto` timeout in `packages/storybook/playwright/global-setup.ts:21` while the previous audit's orphaned Storybook still held port 6006 |
| `app test:components` | FAILED (first attempt) | same |

Not caused by this pass: nothing here loads `packages/desktop/e2e/support/backend.ts` or `packages/cli/script/service-smoke.ts`,
and the failure is deterministic on this host — it reproduces identically in the first-pass audit, before any of
these changes existed.

The app E2E fix is a two-line mock addition (endpoint plus handler, quoted in the defect tracker). It was written,
verified to typecheck and lint the same as before, and then reverted: touching `packages/app/e2e/utils/mock-api.ts`
and `mock-server.ts` makes them in-scope for `anti-slop`, they carry 46 pre-existing warnings, and `lint:changed`
would refuse the branch. It ships in its own package instead. Diagnostics that rule out the two obvious
alternatives: Storybook binds both IPv4 and IPv6 and answers `/index.json` and `iframe.html?id=…` with 200 in
under a second, so the component failure is not a binding or cold-build problem.

| Rerun of the Storybook groups (ports free) | Result |
| --- | --- |
| `session-ui test:components` | **143 passed / 11 failed** (7.0 m) — `basic-tool` (2), `browser-conversation` (2), `file-tool` (2), `file` word-diff and large-file diffs (3), `markdown` inline-code height (1), and one more in the same set |
| `app test:components` | **145 passed / 27 failed** (7.7 m) |

The two Storybook groups therefore do run on this host once port 6006 is free: the component-layer result is a
bounded set of pre-existing visual/interaction failures, not a systemic timeout, and none of them touches the
files this pass changed.

### 9.1 WP-R00A — application regression closure (2026-11-25)

Branch `fix/OB-wp-r00a-app-e2e-closure` off `origin/main@8e73db49`. The missing mock route, the 46 `anti-slop`
warnings and the two infrastructure defects are fixed; the residual failures are spec drift (D-WP-R00-20,
D-WP-R00-22).

| Suite | Before (WP-R00) | After (WP-R00A) | Duration | Evidence |
| --- | --- | --- | --- | --- |
| Application E2E, 549 tests | 1 passed / 548 failed, 528 unmocked | **314 passed / 235 failed**, **0 unmocked** | 29.2 m | `.audit/wp-r00a/e2e-full-3.log` |
| Session UI components, 154 tests | 143 passed / 11 failed | **153 passed / 1 failed** | 4.0 m | `.audit/wp-r00a/comp-sui-2.log` |
| App components, 172 tests | 145 passed / 27 failed | **148 passed / 24 failed** | 7.6 m | `.audit/wp-r00a/comp-app-2.log` |
| `bun run lint:changed origin/main` | refused — 46 warnings in the two mock files | **exit 0**, 0 problems in 7 changed files | — | — |

The component numbers are only comparable after **D-WP-R00-21**: at Playwright's default six workers the same
code scored 106 passed / 66 failed and 110 passed / 44 failed, and every extra failure was a blank
`#storybook-root`, a stylesheet that had not applied yet, or a teardown timeout. Capping the pages one preview
server feeds removed that whole class (`Received: hidden` 46 → 0 and 42 → 0).

`bun run check` re-ran green on this branch (exit 0), and so did the 29/29 production Electron suites —
scheduler 2/2, lifecycle 2/2, queue 6/6, plan 10/10, sandbox 5/5, browser-app 4/4
(`.audit/wp-r00a/electron-*.log`) — so the corrections introduce no security or project-isolation regression.

No row above is a product defect: D-WP-R00-20 and D-WP-R00-22 are expectations written against the pre-redesign
interface, and closing them needs the spec-refresh package rather than a further mock or timeout change.

## 10. Missing `pwsh` and `rg`

- `Get-Command pwsh` / `which pwsh` → not found. Windows PowerShell 5.1 is present at
  `%SystemRoot%\System32\WindowsPowerShell\v1.0`, but the repo's tests call `pwsh` explicitly.
- `which rg` → not found. The server downloads a managed ripgrep at runtime, so search works after first use;
  the doctor check reports its absence as a warning.
- No PATH, execution-policy or security-policy change was made, and no dependency was installed. This is an
  environmental gap with an owner action: install PowerShell 7 (`winget install Microsoft.PowerShell`) and put
  `rg` on `PATH` before the next full verification.

`bun run doctor` → **FAIL** (12 pass, 4 warn, 2 fail) for exactly these two items plus the stale temp directories.

## 11. Host measurements

- Memory: 1,711 MB free of 16,095 MB before cleanup, **4,313 MB free** after stopping the orphaned processes and
  removing the profiles.
- Disk `D:`: **251 GB free of 500 GB (50 % used)**, consistent with the previously recorded 251.5 GiB, so the
  earlier "conflicting" figures were the same volume measured twice, not a second volume.
- Heaviest processes at measurement time: 91 `svchost`, 22 Chrome (the user's own install), 13
  `msedgewebview2`, 12 ChatGPT. No OpenBots process was left running by this pass.

## 12. Verdict

**WP-R00: PARTIAL.**

What is proven on Windows: repository and PR state, the corrected root causes for the scheduler and CLI failures,
`bun run check` green, 29/29 production Electron smoke tests green including the previously blocked scheduler
suite, unit/integration/security stages green.

What keeps it from VERIFIED:

1. `packages/desktop/scripts/windows-installer.test.ts` cannot pass without `pwsh` (environmental), so stage 5 of
   `verify:local` is red.
2. `packaged-cli` fails on a real artifact defect (D-WP-R00-15) that is outside this pass's scope.
3. `packaged-desktop` was never built on this host, so the packaged application stage is BLOCKED.
4. App E2E and both component results are recorded in §9 and §9.1. WP-R00A closed the mock gap, the lint warnings
   and the preview-contention defect; the residual 235 + 24 + 1 failures are expectations written against the
   pre-redesign interface (D-WP-R00-20, D-WP-R00-22) and need their own spec-refresh package.
5. macOS is NOT TESTED — no host.
6. Node ≥ 26.4.0 build step is BLOCKED on this host.

WP-R08A may begin only after items 1, 2 and 3 are cleared or explicitly accepted as external blockers; the
corrections in this pass do not block it.

**WP-R00A: PARTIAL.** Closed: the `GET /api/experimental/migration/namespace` mock (D-WP-R00-18), the 46
`anti-slop` warnings that made those two files unlintable, the Storybook cold-start navigation timeout
(D-WP-R00-19) and the preview-worker contention (D-WP-R00-21). Application E2E went from 1 to **314 of 549** with
zero unmocked requests, session-ui from 143/11 to **153/1**, app components from 145/27 to **148/24**, and the
29 production Electron tests stayed green.

Not VERIFIED because the application E2E suite (235), app components (24) and session-ui (1) still carry failures,
and every one of them is a stale expectation against the redesigned interface (D-WP-R00-20, D-WP-R00-22). The
packaged CLI (D-WP-R00-15), the unbuilt packaged desktop, Node ≥ 26.4.0, `pwsh`/`rg` (D-WP-R00-17), temp-directory
hygiene (D-WP-R00-16) and macOS are untouched by this pass and stay recorded in §10 and §11.

## Marketplace authorization (MP-WP04D, 2026-11-26)

D-WP-R00-23 (packaged application: startup, sidecar, approval authority, secure credential storage,
protected approval surface, plugin install and inventory, cancellation, changed-content rejection, skill
import, restart, audit persistence, shutdown, cleanup) is **NOT RUN for this revision**. No packaged artifact
matches it and `pwsh` is not on PATH (`bun run doctor`: 2 fail), so the installer suite cannot execute either.
Development-mode Electron results are not substituted. See `doc/fix/WP-R11/MP-WP04D-REPORT.md` §10 for the
exact blocker and the owner action. Source-level authorization changes are covered by core and server suites
there; nothing in this file is promoted by them.
