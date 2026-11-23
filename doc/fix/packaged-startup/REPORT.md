# WP-F04 — Packaged application startup and installer stabilization

Branch `fix/OB-packaged-startup`, base `origin/main@645147e8`, worktree `.worktrees/OB-packaged-startup`.
Host: Windows 10.0.26300 x64 · Bun 1.4.4 · Electron 44.9.1 · unsigned development channel build.
Companion document: `DEFECT-TRACKER.md` in this directory.

Status: **one P0 startup defect found, fixed and verified end to end against a real NSIS-installed
artifact set. The package is not complete** — see §11 for exactly what is verified and what is not.

## 1. Repository state

| Item | Value |
| --- | --- |
| `origin/main` | `645147e81ecaa625ee9e580484869e65ca578fbc` (fetched before branching) |
| Branch | `fix/OB-packaged-startup` |
| Base commit | `645147e8` |
| Worktree | `D:\app\proj\openbots-dev\.worktrees\OB-packaged-startup` |
| Commit | none — nothing is committed, pushed or merged |
| Changed files | `packages/desktop/src/main/service/registration-file.ts`, its test, `packages/desktop/e2e/browser/packaged.spec.ts` |

The main checkout (on `fix/OB-project-folder-icons`) and every other worktree were left untouched,
including the unreviewed `.worktrees/OB-script-approval` (WP-F03) and `.worktrees/OB-drive-lifecycle`.

### Prerequisites that are not complete

- **WP-F03 is not merged.** `doc/fix/script-approval-lifecycle/REPORT.md` exists only as uncommitted
  work on `fix/OB-script-approval-lifecycle` (worktree `.worktrees/OB-script-approval`); `origin/main`
  still carries the pre-fix approval lifecycle. This package is based on `origin/main` as instructed and
  therefore does not include those fixes.
- **WP-F01/WP-F02 are not labelled anywhere in the repository** (`grep -r "WP-F0[123]"` finds nothing).
  Their substance is present on `main` (script tool, permission lifecycle, GATE-A/PHASE-B audit
  documents, desktop acceptance suites), which is what this package builds on.
- **CI is unavailable** (documented in `doc/audit/release/FINAL-READINESS-REPORT.md` as D20: every run
  failed before starting on a billing annotation). All evidence below is local.

## 2. Confirmed root cause — the packaged backend was never found

This is the defect behind "Couldn't start OpenBots" and the packaged backend readiness timeout.

The desktop starts its backend by spawning the bundled CLI with `serve --service`, and then waits for
that process to register itself. **The two sides disagree about the registration file name**, so the
desktop waits forever for a service that is already running.

| Side | Source | Name produced for this build |
| --- | --- | --- |
| CLI writes | `packages/cli/src/services/service-config.ts` `filename()` — the build channel, sanitized with `[^a-zA-Z0-9._-] → -`, case preserved | `service-fix-OB-packaged-startup.json` |
| Desktop reads | `packages/desktop/src/main/service/registration-file.ts` — channel recovered from the version with `^0\.0\.0-([a-z][a-z0-9-]*)-`, which cannot match an upper-case or dotted channel | `service-fix.json` |

A build from any branch whose name contains an upper-case letter (this repository's `fix/OB-…`,
`feature/OB-…` convention) produces a version like
`0.0.0-fix-OB-packaged-startup-202611221839`. The channel part is `fix-OB-packaged-startup`; the
lower-case-only pattern stops at `fix`, so the desktop looks for a file no CLI ever writes.

Observed consequences, in the application's own logs (`<profile>/desktop/logs/<day>/main.log` and
`<profile>/data/openbots/log/openbots.log`):

```
main.log   13:03:59  v2 CLI background service starting { reason: 'missing' }
main.log   13:04:05  main window visible
main.log   (no "v2 CLI background service ready" — ever)
cli.log    19:04:05  args="[serve,--service]" → database schema bootstrap completed
state/…    service-fix-OB-packaged-startup.json  {"id":…,"url":"http://127.0.0.1:59804","pid":16996,…}
cli.log    19:04:35  args="[serve,--service]"   ← a second contender, 30 s later
cli.log    19:05:05  args="[serve,--service]"   ← a third contender, 30 s later
```

The backend had started and registered correctly; the desktop could not see it, so the renderer never
received a connection, the startup screen stayed up, and the recovery watchdog eventually showed
"Couldn't start OpenBots". **The same mismatch explains the duplicate backend processes**: every
`startupStallTimeout` (30 s) the client concluded nothing was running and recruited another contender
while the first one was serving.

This is not a packaged-only code path — any unstaged build of a branch with an upper-case letter in its
name is affected — but the packaged app is where it surfaces, because a packaged build is where the
CLI is a real binary with an embedded channel and where users see the failure.

### Why the release builds hid it

Release channels are `latest`, `dev`, `beta`, `next`: all lower-case, and all mapped to the shared
`service.json`, which the lower-case pattern also produces. The defect only appears on branch builds.

## 3. Fix

`packages/desktop/src/main/service/registration-file.ts`

- The channel is recovered from the version as everything between the `0.0.0-` prefix and the trailing
  build stamp (`/^0\.0\.0-(.+)-[0-9]+$/`), so upper-case letters, dots and dashes survive.
- It is then sanitized exactly as the CLI sanitizes it (`[^a-zA-Z0-9._-] → -`), so both sides compute
  the same file name for every channel, including a channel that ends in digits (`fix-OB-1234`).
- Unparseable versions and `undefined` still fall back to the shared `service.json`, and `local` still
  maps to `service-local.json`, so no existing behaviour is lost.

`packages/desktop/src/main/service/registration-file.test.ts`

- New cases: a branch channel keeps its case and separators; a channel ending in digits keeps them.
- Existing cases (release channels, `local`, unparseable version) unchanged and still passing.

`packages/desktop/e2e/browser/packaged.spec.ts`

- The profile-isolation test no longer hard-codes `service.json`; it derives the registration name from
  the packaged CLI's version file with the same function the application uses. A branch build
  legitimately writes a channel-named file, and a test that assumes the release name fails for a
  reason that is not a defect.
- The two relaunch scenarios get a budget that covers two full launches (`test.setTimeout(240_000)`),
  because one cold launch plus one warm launch cannot fit in the suite's 90 s default.

## 4. Before and after (real packaged artifacts)

Built from this worktree: CLI `0.0.0-fix-OB-packaged-startup-202611221839` (263,373,312 bytes),
`electron-builder 26.15.7`, NSIS `oneClick`, per-user.

| Scenario | Before the fix | After the fix |
| --- | --- | --- |
| `packaged.spec.ts` "the packaged application starts its backend and reaches its own interface" | **fail, 1.8 min** (shell never visible; `Couldn't start OpenBots`) | **pass, 28.2 s** |
| Service discovery in `main.log` | `service ready` never logged | `service ready`, `probed: true` on relaunch |
| Backends for one launch | a new contender every 30 s | exactly one |

The failing run and the passing run used the same machine, the same installer output and the same test
file; only `registration-file.ts` (and the test's own channel-aware expectation) differ.

## 5. Startup lifecycle, reviewed against the existing implementation

The existing architecture is kept; nothing parallel was added.

| Stage | Where it lives | State |
| --- | --- | --- |
| Electron init | `src/main/index.ts`, `configureApplication()` | unchanged; window before bundle, scheme registered before ready |
| Configuration validation | `configureApplication()`, `resolveProfile()` | unchanged |
| Bundled runtime and executable paths | `service/desktop-cli.ts` `resolve`/`resolveBundledCli` | unchanged; version read from `openbots-cli.version` beside the binary |
| Application storage | `src/main/storage/*` | unchanged |
| Existing backend detection | `service/sidecar-probe.ts`, `client Service.discover` | **fixed indirectly** — the probe now looks in the file the CLI writes |
| Start or reconnect | `service/background-service.ts` `ensure()` | unchanged |
| Identity and compatibility | `client/src/service-probe.ts` `probeResult()` (`/api/info`, pid + version match) | unchanged; verified working |
| Confirmed readiness | `probeResult()` returning `state: "ready"` — not process creation | verified: a spawned process is not treated as ready until `/api/info` answers |
| Service registration | `cli/src/services/service-config.ts` + `server-process.ts` `onListen` | unchanged; verified to register before any client can use it |
| Project and chat restoration | `lifecycle/*`, app restore path | not exercised by this package (see §11) |

Bounded retries exist (`service-timing.ts`: `spawnDelay` 5 s, `maxSpawnDelay` 30 s,
`startupStallTimeout` 30 s, `promiseTimeout` 120 s) and port conflicts are handled by
`server-process.ts` `addressInUse`/`findIncumbent`, which adopts an incumbent instead of failing. None
of those timeouts was raised or lowered by this package.

## 6. Installer

`bun run package:win` (from `packages/desktop`) with the locally built CLI in
`resources/openbots-cli.exe`:

- **Built successfully twice**, exit 0, including NSIS compression, signing step (no certificate
  configured, so unsigned), and block-map generation.
- The reported **`Internal compiler error #12345: error creating mmap`** did **not** reproduce on this
  host in either run. It is recorded as not reproduced, not as fixed: the previous record
  (`doc/audit/release/FINAL-READINESS-REPORT.md` D09) observed it on a different host/session where
  `oxlint` also failed to allocate, and the usual causes are a full or fragmented `%TEMP%`, a small
  pagefile, or two NSIS runs sharing a temporary directory. Nothing in the packaging configuration was
  changed to make it pass.
- Artifacts (unsigned development channel):

| Artifact | Size | SHA-256 |
| --- | --- | --- |
| `packages/desktop/dist/openbots-desktop-win-x64.exe` | 263,651,849 | `778848736ea115c6b2837810ff1082bc216bf4e364a8179c402656db51a02b6b` |
| `packages/desktop/dist/win-unpacked/OpenBots Editor Dev.exe` | — | `4c492d4087cecced74d7f180484871ff9d6d214c9f57fb1b37fa32c653a451fe` |
| `packages/desktop/dist/win-unpacked/resources/openbots-cli.exe` | 263,373,312 | `31d4a2b78e77564b4709bbf7b56a399139fec269c475bca8661a40a03dc70a9c` |

`dist/openbots-desktop-win-x64.exe` is the installer produced from the fixed sources
(`out/main/index.js` and `resources/app.asar` were written at 13:13, after the fix; the pre-fix
lower-case-only pattern is absent from the built bundle).

## 7. Startup performance (measured, this host)

| Measurement | Value | How |
| --- | --- | --- |
| Cold start, `app starting` → `v2 CLI background service ready` | **5.74 s** (13:34:44.393 → 13:34:50.136) | packaged app, fresh profile, `main.log` |
| Warm relaunch, `app starting` → `service ready` | **40 ms** (13:35:44.419 → 13:35:44.459), `probed: true`, same backend pid | packaged app, same profile, backend already running |
| Packaged acceptance scenario (splash, renderer, shell visible) | **28.2 s** | `packaged.spec.ts` PKG-01 |

Screenshot of the packaged build after PKG-01 passed: `evidence/packaged-launch.png` — the application
scheme (`oc://renderer/`), sidebar rail, tab strip, OpenBots robot mark, "Think Beyond. Automate
Everything." and the "Preparing editor..." state, i.e. the shell rather than the boot screen.

There is no pre-existing baseline for these numbers in the repository
(`FINAL-READINESS-REPORT.md`: "Startup was not instrumented separately, so cold/warm startup times are
NOT [measured]"), so these are the first packaged measurements recorded; they are not a comparison.
The 20× repeat requirement in §13 of the brief is **not** met (§11).

## 8. Process lifecycle, verified by observation

| Check | Evidence |
| --- | --- |
| A graceful quit ends the application and leaves no app process | `CloseMainWindow()` on the packaged app → 0 `OpenBots Editor Dev.exe` processes within 15 s |
| The backend is a shared service and survives a quit | registration file still present, backend pid unchanged |
| A relaunch reuses the running backend instead of starting another | second launch: `probed: true`, ready in 40 ms, backend pid identical, `openbots-cli.exe` count unchanged |
| Duplicate contenders | before the fix: a new `serve --service` every 30 s; after: one, reused |
| Cleanup of processes started during this package | every leaked `openbots-cli.exe` (including ones left by force-killed tests) was stopped through its profile's own `service stop`; final count 0 |

Single-instance enforcement (`acquireApplicationLock`, `requestSingleInstanceLock`) and the PID/instance
record were read but not modified; their behaviour under a second launch of the *same* profile is
covered by the existing `lifecycle/profile` code and was not re-verified here.

## 9. Namespace and resources

- Installer artifact name `openbots-desktop-win-x64.exe`, product `OpenBots Editor Dev` (dev channel),
  app id `ai.openbot.desktop.dev` — unchanged by this package.
- Packaged resources verified present in `dist/win-unpacked`: `resources/openbots-cli.exe`,
  `resources/openbots-cli.version`, `openbots-sandbox.exe` + manifest beside the executable,
  `resources/app.asar`, icons under `resources/icons`, and the `@lydell/node-pty-win32-x64` prebuilds
  (`afterPack` asserts each of these; the packaging run passed those assertions).
- No `opencode` branding was introduced; nothing in this diff touches names, paths, protocols or
  registry entries.

## 10. Security

- The fix only changes which registration **file name** the desktop looks up inside the profile's own
  state directory. It does not relax authentication: the endpoint still needs the registration's
  password, and `probeResult` still verifies the answering process's pid and version.
- The packaged window still runs with `sandbox: true`, `contextIsolation: true`,
  `nodeIntegration: false`, no `webviewTag` — asserted by `packaged.spec.ts` and passing.
- No security control was disabled to make the installer or the app work. Signing was skipped because
  no certificate is configured on this host, which is the existing development-channel behaviour.

## 11. What is verified, and what is not

Verified on real packaged artifacts:

- PKG-01 clean packaged startup — **pass, 28.2 s** (fails on the unfixed code).
- Hardened renderer preferences — pass.
- Packaged payload (embedded browser + extensions host markers, bundled CLI present) — pass.
- Clean restart and service reuse — verified manually with logs and process counts (§7, §8).
- Installer build — **pass**, twice, exit 0.
- `bun typecheck` in `packages/desktop` — clean (2,864 files, 2 projects).
- `bun test src/main/service/registration-file.test.ts` — 6 pass, 0 fail.

Not verified — recorded as blockers or failures, never as passes:

| Area | Status |
| --- | --- |
| `packaged.spec.ts` relaunch scenario (PKG-07/PKG-10 automation) | **blocked**: Playwright's `app.close()` hangs against this build (test hit its 240 s budget). The product behaviour it asserts is verified manually (§8) |
| `packaged.spec.ts` profile-isolation scenario (PKG-03/PKG-08 automation) | **fails**: the registration is gone after Playwright's close. Manual graceful close keeps it, so the discrepancy is in the harness quit path, not yet explained |
| PKG-05/06 (timeout, port conflict), PKG-11/12 (missing resource, corrupted config), PKG-14…19 (install/upgrade/repair/uninstall, custom and Unicode paths, standard user) | not run; the NSIS installer E2E is opt-in (`openbots_E2E_INSTALLER=1`) and writes outside a temporary directory |
| PKG-21/22 (packaged browser automation, packaged script execution) | not run against the packaged build in this session |
| PKG-24 (macOS) | **not run — no macOS host**. Not claimed |
| §12 packaged functional smoke suite | not run |
| §13 20× repeated startup/shutdown, memory and process-count series | not run (single measurements only, §7) |
| `bun run check` | cannot run on this host (`oxlint` allocator failure, carried from WP-F03 A8) |
| `bun run lint:changed origin/main` | fails in its own script (`SyntaxError: JSON Parse error: Unexpected EOF` in `script/lint-changed.ts:47`), so no lint signal was obtained |
| `bun run test:security`, `bun run verify:local --all` | not run in this worktree |
| GitHub Actions | blocked by the billing annotation recorded as D20 |

Local build caveats (environment, not product):

- `bun install --frozen-lockfile` aborts in this worktree with
  `ENOENT: … failed to link package: @sentry/server-utils@10.73.0 (copyfile)`. Installing with
  `--linker=hoisted` succeeds (2,203 packages). With that layout `electron`'s postinstall does not run
  (`node install.js` was run by hand) and the package scripts that hard-code
  `node_modules/electron-vite/bin/electron-vite.js` are at the repository root, so the build was
  invoked as `node ../../node_modules/electron-vite/bin/electron-vite.js build`. `bun.lock` was
  restored with `git checkout` after the install; the only tracked changes are the three files above.
- The bundled CLI was built locally (`bun run script/build.ts --single --baseline --skip-install`)
  because the `@openbots/cli-*` packages are CI release artifacts and are not published to npm
  (`GET @openbots%2fcli-windows-x64-baseline - 404`).

## 12. Release readiness

**Not ready to merge, not ready to release.** One P0 defect is fixed and proven against a real
packaged build, and the installer builds on this host, but the acceptance matrix is largely unexecuted:
installation/upgrade/uninstall, the packaged smoke suite, process and startup repetition, the security
suites, and macOS. The two Playwright scenarios that fail are a harness quit-path problem whose product
behaviour was verified by hand — they must be made to run before this package can claim PKG-07/08/10.

Recommended order for the rest of WP-F04: make Playwright's quit path measurable (or replace the
relaunch assertion with the process/registration checks used above), run the opt-in installer E2E, then
the smoke suite, then the 20× repetition series on an idle host.

---

# WP-R06 — packaged application, installer and release verification

Base `origin/main@34b21a54`, branch `fix/OB-packaged-startup`, worktree `.worktrees/OB-packaged-startup`, host Windows
10.0.26300 x64 (Bun 1.4.4, Electron 44, electron-builder 26.15.7). `6bdf2ea1` was already contained in `main`, so the
branch was fast-forwarded to `main` before this pass. **No product code changed**: this pass built, installed and
exercised the packaged application and recorded what is proven.

## 1. Build

| Step | Command | Exit | Duration |
| --- | --- | --- | --- |
| Prebuild (icons, metainfo, CLI staging) | `bun run prebuild` | 0 | ~3 s |
| Bundle | `node ../../node_modules/electron-vite/bin/electron-vite.js build` | 0 | 15.4 s renderer |
| Package | `node ../../node_modules/electron-builder/out/cli/cli.js --win --config electron-builder.config.ts` | 0 | ~4 min |

`bun run build` itself fails on this worktree because `electron-vite` is hoisted to the root `node_modules` (PKG-09); the
direct invocation is the working equivalent. Artifacts: `dist/openbots-desktop-win-x64.exe` (263,649,233 B, SHA-256
`83a82759…4752a5`), `dist/win-unpacked/` with `resources/openbots-cli.exe` (263,373,312 B), `openbots-cli.version`
(`0.0.0-fix-OB-packaged-startup-202611221839`), `openbots-sandbox.exe` (39,424 B) + manifest.

## 2. Packaged end-to-end

| Run | Command | Exit | Result |
| --- | --- | --- | --- |
| Packaged browser suite | `bun ../../node_modules/@playwright/test/cli.js test --config e2e/browser/playwright.config.ts --grep "packaged\|installer"` | 1 | **3 passed, 2 failed, 1 skipped** (9.6 min) |
| Installer (opt-in) | `openbots_E2E_INSTALLER=1 … --grep "installer"` | 0 | **1 passed** (2.7 min) |

Passing packaged scenarios: backend start to interactive shell (53.9 s), hardened renderer preferences, embedded browser
and extensions host inside the asar.

Failing packaged scenarios, both reproduced:

1. `closing the packaged application leaves no app process and relaunching reuses its service` — `app.close()` never
   completed, 240 s timeout.
2. `the backend the application starts stays in its own profile and can be stopped` — after quit, the profile's
   registration file no longer exists.

The installer run installs (37.6 s), launches with its own backend (59.3 s), closes leaving **1 backend running** (90.4 s),
upgrades (109.1 s), launches the upgraded app (121.7 s), and uninstalls with nothing left running (161.2 s). The contrast
with failure 2 is the lead: from the installed layout the service survives close, from `dist/win-unpacked` under
`packaged.spec.ts` it does not.

## 3. Reconciliation of the previous packaged result

The WP-R05 record reported six packaged failures, all `openbots-cli.exe` ENOENT, because no packaged build existed in the
browser worktree. With the CLI staged and the installer built, those six reduce to **2 failures, 1 skip, 3 passes** for
the packaged group, and the skip is the installer test's opt-in flag — which passes when set. The defect is therefore not
"missing packaged CLI" any more; it is the two lifecycle failures above.

## 4. Documents in this pass

`PACKAGING-ARCHITECTURE.md`, `WINDOWS-INSTALLER-REPORT.md`, `MACOS-PACKAGING-REPORT.md`, `LINUX-PACKAGING-REPORT.md`,
`STARTUP-PERFORMANCE.md`, `UPGRADE-VERIFICATION.md`, `PROFILE-ISOLATION.md`, `PACKAGED-SECURITY.md`,
`PRODUCTION-SMOKE-TESTS.md`, `STRESS-TEST-REPORT.md`, `ARTIFACT-MANIFEST.md`, `RELEASE-BLOCKERS.md`, `READINESS.md`, the
PKG table below, and raw logs in `evidence/.audit-r06-*.log`.

## 5. Verdict

**BLOCKED.** Windows packaging and installation are proven end to end; shutdown and backend reuse are not, and everything
downstream of them (warm start, upgrade data preservation, the packaged feature matrix, stress repetitions) is unverified.
The artifact is unsigned and macOS/Linux have no host. Not release-ready.

## 6. CI

`.github/workflows/check.yml` and `test.yml` are the PR gates; packaging/release workflows keep their own triggers. The
previously reported CI billing restriction still prevents hosted packaging jobs on this repository, so every result above
is a local verification, not a CI verification. No workflow was modified or disabled.
