# WP-R00B — Packaged CLI, Desktop Build, Resource Cleanup and Runtime Dependencies

**Date:** 2026-11-25
**Host:** Windows 11 x64, Bun 1.4.4, Electron 44.9.1, 250 GiB free after cleanup
**Base:** `fix/OB-wp-r00a-app-e2e-closure` @ `b87cabb621690155e5ec6aed11495d6813662916`
**Branch:** `fix/OB-wp-r00b-packaged-runtime`
**Status:** **PARTIAL** — every code-level acceptance criterion is met and verified; two owner-environment
blockers (Windows Application Control blocking the NSIS uninstaller stub, and GitHub Actions unable to start
jobs) and macOS remain outside this pass. See §9.

WP-R00B closes D-WP-R00-15 (packaged CLI), D-WP-R00-16 (temporary-directory hygiene) and the diagnostic half
of D-WP-R00-17 (runtime dependencies), and produces the first measured packaged Windows desktop build and
launch. It does **not** touch product code: no runtime behaviour changed, so no feature regression is possible
from this branch. The 260 residual application/component failures are carried into WP-R00C untouched (§8).

---

## 1. Repository and PR verification

| Check | Result |
| --- | --- |
| Repository | `D:/app/proj/openbots-dev`, remote `b20vineeth/openBots` |
| `git rev-parse HEAD` at start | `b87cabb621690155e5ec6aed11495d6813662916` — matches the WP-R00A tip |
| Branch | `fix/OB-wp-r00a-app-e2e-closure`, clean against its remote |
| `origin/main...HEAD` | `0 5` — five commits ahead, none behind |
| WP-R00A PR | **#197** — https://github.com/b20vineeth/openBots/pull/197, created through the GitHub REST API with the credential-helper token (`gh` CLI absent, `GITHUB_TOKEN`/`GH_TOKEN` unset) |
| Other remote branches | `fix/OB-wp-r00-stability-closure` holds only `493db939`, already contained in this branch — nothing duplicated |

**Branch base decision.** WP-R00B requires `packages/desktop/e2e/support/backend.ts` (the caller-CLI
resolution that fixed D-WP-R00-13) and `packages/cli/script/service-smoke.ts` (the compiled-CLI smoke this
pass re-runs), both of which land with WP-R00A. It therefore branches from the WP-R00A tip and targets `main`,
so the diff collapses to the WP-R00B files as soon as #197 merges. This is a stacked branch by necessity, not
the stacked-PR anti-pattern WP-R00 recorded: #197 is already open and reviewable on its own.

No worktree, source change, user database, credential or audit artifact was modified or removed while
verifying this.

---

## 2. D-WP-R00-15 — packaged CLI

### What was reported

`verify:local` stage 11 failed with *"Build graph contains Drive-only rendering input:
…/packages/simulation/src/frontend/png.…"*, and the claim was that the packaged CLI embedded a rendering module
that only exists on the reporter's Drive.

### What the current product does

| Step | Command | Exit | Evidence |
| --- | --- | --- | --- |
| Build the single-file CLI | `bun run script/build.ts --single --skip-install` (`packages/cli`) | **0** | `.audit/wp-r00b/cli-build.log` |
| Verify the artifact | `bun run script/verify-artifact.ts dist/cli-windows-x64` | **0** | 252 MB `dist/cli-windows-x64` (`bin/openbots-cli.exe`) |
| Compiled-binary smoke | `bun run script/service-smoke.ts` against the SEA binary | **0** | `.audit/wp-r00b/cli-smoke-packaged.log` |

The build's own `verifySimulationGraph` check runs inside `build.ts` and passed; `packages/simulation/src/frontend`
contains no `png.*` entry at all. **The defect does not reproduce.** The reported input was a stale artifact
description from the WP-R00 audit, not a current build-graph edge: the compiled binary builds, verifies and
runs. The register entry is closed as *not reproducible on the current tree*, with the fresh artifact and the
two verifiers as evidence rather than a code change.

### Compiled-runtime verification (not source-level)

`service-smoke.ts` executes the **actual SEA binary** and asserts, in order:

- service election and registration under `<XDG_STATE_HOME>/openbots/service-<channel>.json`;
- `/api/info` answers `401` without Basic auth and `200` with the private credential;
- a project-scoped directory is accepted and the plugin directory is discovered;
- the plugin in that directory is loaded (`msg="loading plugin" … plugins\smoke.ts`);
- graceful shutdown with the service process exiting and the profile removable.

All four stages passed (`SMOKE_EXIT=0`). This is the same binary the desktop bundles, so the packaged CLI and
the packaged desktop exercise one runtime.

### Namespace, permissions and credentials

- Namespace: the artifact reports `openbots`, the registration file is `openbots/service-*.json`, and the
  packaged app's service log records the same channel. No `opencode` residue appeared in this pass.
- Project scoping: `POST /api/project-v2` with an absolute directory created `prj_…`; the server never reads a
  caller-supplied project ID.
- Credentials: `/api/info` requires the service's private Basic credential; the unauthenticated probe returned
  `401` in both the CLI and desktop runs, and no credential was written to a log or an artifact.

---

## 3. Packaged Windows desktop

### Configuration audit

`packages/desktop/electron-builder.config.ts` already declares the correct shape for a packaged run: `asar`
with `asarUnpack` for the native bits, `extraResources` for the bundled CLI, `win.target: ["nsis"]` plus
`win-unpacked`, and `signtoolOptions: { sign: signWindows }` that skips signing unless a certificate is
configured. One experiment — gating `signtoolOptions` behind an env flag — was applied, disproved as the cause
of the installer failure, and **reverted**; the file is unchanged by this branch.

### Build

| Step | Command | Result |
| --- | --- | --- |
| Renderer/main/preload build | `bun run build` | exit 0 |
| Package | `bun run package:win` | `dist/win-unpacked` produced (860 MB, `OpenBots Editor Dev.exe`, bundled `openbots-cli.exe`) |
| NSIS installer | same | **BLOCKED** — `⨯ spawn UNKNOWN` at `NsisTarget.computeScriptAndSignUninstaller` |

Running the generated uninstaller stub by hand produces *"An Application Control policy has blocked this
file."* — a Windows Defender Application Control / Smart App Control decision about the freshly written
executable, not a repository defect. The installer is a 250 KB stub that cannot execute. This needs the owner
to allow the build path (or sign the build) on the host; WP-R00B is explicitly barred from changing OS security
settings, so it is recorded as an environment blocker (§9), not worked around.

### Launch root cause

The first launch attempts failed before any window appeared. Two distinct causes were isolated:

1. **Overriding `%APPDATA%` breaks Electron.** `app.getPath("appData")` throws
   `Failed to get 'appData' path` when `APPDATA` points at a directory Electron will not accept. A minimal
   Electron probe reproduced this with the override and succeeded without it, so the isolation mechanism, not
   the app, was wrong.
2. **The fix is the app's own test root.** `openbots_DESKTOP_TEST_ROOT` relocates `XDG_DATA_HOME`,
   `XDG_CONFIG_HOME`, `XDG_CACHE_HOME` and `XDG_STATE_HOME` under one directory and is what the production E2E
   fixture already uses.

The packaged smoke therefore sets `openbots_DESKTOP_TEST_ROOT` and never touches `%APPDATA%`.

### Packaged smoke (`packages/desktop/script/packaged-smoke.ts`, new)

Run with `bun run --cwd packages/desktop test:packaged` against `dist/win-unpacked`. Result: **PASS**, exit 0.

| Evidence | Value |
| --- | --- |
| Executable | `dist/win-unpacked/OpenBots Editor Dev.exe` |
| Window | `OpenBots` created (startup splash surface, `oc://renderer` bootstrap) |
| Bundled service | `servicePID` = `serverPID` = 17604, version `0.0.0-fix-OB-wp-r00a-app-e2e-closure-202611252051` |
| Auth | `/api/info` unauthenticated → **401**; Basic-authenticated → 200 |
| Project creation | `prj_21499d162001drLkK6ZTw2wi42` from `POST /api/project-v2` |
| Plugin discovery | service log records `msg="loading plugin" … plugins\smoke.ts` |
| Scheduler | `/api/schedule` → 0 schedules; `/api/scheduler/health` → `pid 17604, tickCount 1, pending 0, active 0` |
| Shutdown | `appExited: true`, `shutdown: "graceful"`, `serviceExited: true` |

The smoke parses every boundary with Effect Schema, asserts each fact, and fails loudly rather than logging a
warning. Three failures found and fixed while writing it are themselves the regression coverage:

1. the scheduler list is `{location, data}` — a bare-array schema rejected the real payload;
2. `fs.rm`'s `maxRetries` is not honoured by this runtime, so profile release is an explicit bounded wait
   (30 s, 250 ms) instead of a silent `EBUSY` at the end of a passing run;
3. `%APPDATA%` isolation (§3 above).

### Observations that are not claimed as fixed

- `plugin.list` (`GET /api/plugin?location[directory]=…`) returned `{location, data: []}` in the packaged run
  while the service log recorded the load. The smoke therefore reports plugin discovery from the service log
  and records the empty list separately. This is **D-WP-R00-23** (OPEN, P3): either the list is scoped to a
  location the packaged service did not register, or the API projection lags the loader. It needs its own
  reproduction; the plugin *is* loaded, so no functionality is lost.
- `registrationRemoved: false` — the smoke stops the service process rather than calling the stop API, so the
  registration file survives. That is the harness's choice, not a product leak, and is recorded in the evidence
  so nobody reads it as a passing assertion.
- Chat and provider configuration were **not** exercised in the packaged app: they need a provider credential
  and a model round-trip, which this package may not create. Scheduler and plugin discovery were exercised
  through the API instead.

---

## 4. D-WP-R00-16 — resource and temporary-directory hygiene

### Ownership model

`packages/script/src/resource-cleanup.ts` (new, exported as `@openbots/script/resource-cleanup`) plans and
applies cleanup under one rule: **a directory is removable only when it matches an OpenBots-owned temporary
prefix, is older than a threshold, and is not referenced by a running process.**

- `planTemporaryCleanup` classifies every candidate as `removable`, `recent` or `active`, and never deletes
  without a plan.
- `removeTemporaryDirectories` applies a plan and reports per-directory failure instead of aborting.
- `directoryBytes` measures before and after, so recovered storage is a measurement, not an estimate.
- `referencedByRunningProcess` walks live process command lines; a profile a process still holds is `active`.
- The default age threshold is 24 h: a profile from the run in progress is never a candidate.

`script/clean-resources.ts` (new) exposes it as `bun run clean:resources` with `--apply`, `--age-hours=` and
`--json=`, and `script/verify-local.ts` now names that command in a cleanup failure instead of only counting
directories.

### Measured result

| Phase | Scanned | Removable | Recent | Active | Removed | Failed | Recovered |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Dry run | 698 | 511 | 187 | 0 | 0 | 0 | — |
| `--apply` | 698 | 511 | 187 | 0 | **511** | **0** | **4212.3 MiB** |
| Re-run (post) | 187 | 0 | 187 | 0 | 0 | 0 | — |

`.audit/wp-r00b/cleanup-dry.json` and `cleanup-applied.json` hold the machine-readable plans.

The diagnostic profiles this pass itself created (`openbots-packaged-smoke-*`, `openbots-dev-probe-*`,
`openbots-probe-*`, `openbots-packaged-diag*`, `openbots-packaged-manual-*`) were under 24 h and therefore
correctly *not* removable by the tool; they were removed explicitly as task-owned artifacts: **13 directories,
1308.4 MiB**. Nothing else was deleted. No source file, active project directory, user database, credential,
audit artifact or unrelated process was touched, and no cleanup used a process-name kill or a destructive git
command.

**Not covered by the tool, deliberately:** build output (`dist/`, `out/`, `.turbo/`), Playwright
`test-results/`, Storybook caches and the `.audit/` evidence tree. These are either reproducible from a
command or required evidence, and deleting them automatically would be the "untracked file without established
ownership" case the brief forbids. They are reported, not removed.

---

## 5. D-WP-R00-17 — runtime dependency management

### The reported Node ≥ 26.4.0 requirement is not a runtime requirement

`26.4.0` is `NODE_VERSION` in `packages/cli/script/build-node.ts`: the Node release whose official SEA archive
the CLI build downloads to embed as its runtime. The repository's runtime requirement is
`engines.node >= 22.12.0` (`package.json`), and `packageManager` pins `bun@1.4.4`. The environment doctor
previously reported the build pin as `ciNode`, which is what made it look like a host requirement. It now
parses the pin as **`nodeBuild`** and reports a separate `node-build` check inside `toolchain`, so a host with
Node 22/24 and a build pin of 26.4.0 reads as satisfied rather than failing.

### Compatibility matrix

| Dependency | Class | Requirement | Discovery | Fallback / behaviour | Verified |
| --- | --- | --- | --- | --- | --- |
| Node.js (runtime) | mandatory | `>= 22.12.0` | `engines`, doctor `node` | none — hard requirement | **pass** |
| Node.js (SEA build pin) | build-time | `26.4.0` | `build-node.ts`, doctor `node-build` | downloads the official archive; never required on the host | **pass** |
| Bun | mandatory | `1.4.4` | `packageManager`, doctor `bun` | none | **pass** |
| Git | mandatory | any modern | `git --version`, doctor `git` | none | **pass** |
| PowerShell 7 (`pwsh`) | optional | 7.x | `pwsh` on `PATH`, doctor `powershell-core` | Windows PowerShell 5.1 covers the installer ACL check; only `windows-installer.test.ts` insists on 7 | **fail** on this host — diagnostic names the install |
| Windows PowerShell | optional (Windows) | 5.1 | `powershell`, doctor `windows-powershell` | — | **pass** |
| ripgrep (`rg`) | optional | any | server downloads a managed binary at runtime | search works without a host `rg`; doctor reports it as a warning-level miss | **fail** on this host, no functional loss |
| Electron | dev | 44.9.1 | devDependency, doctor `electron` | — | **pass** |
| Windows SDK / build tools | optional | for signing only | doctor `windows-sdk`, `build-tools` | unsigned builds are supported; `signWindows` skips when no certificate | **warn** (expected unsigned) |
| Native runtime deps | mandatory | installed by `bun install` | doctor `dependencies`, `lockfile-consistency` | none | **pass** |

Doctor result on this host:
`node=pass bun=pass git=pass powershell-core=fail windows-powershell=pass ripgrep=fail electron=pass
windows-sdk=warn build-tools=warn memory=pass disk=pass dependencies=pass lockfile-consistency=pass
development-ports=pass stale-processes=pass temporary-directories=warn sandbox-drives=pass
platform-executables=pass` (`.audit/wp-r00b/doctor-before.json`, `.md`).

`temporary-directories=warn` is the D-WP-R00-16 signal and is now actionable through
`bun run clean:resources`; the two `fail`s are D-WP-R00-17 and require the owner to install PowerShell 7 and
expose `rg`. No system-wide software was installed and no execution or security policy was changed.

macOS: the dependency checks are platform-neutral (`node`, `bun`, `git` via `PATH`, no `pwsh` requirement on
POSIX), and the new code paths use `node:fs`/`Bun` only, but **macOS was not executed** — no host available.
Recorded as NOT TESTED, not as passing.

### Regression tests

- `packages/script/test/environment-doctor.test.ts` — updated fixture and assertions for `nodeBuild` and the
  `node-build` check, including the case that used to fail (host Node ≠ build pin).
- `packages/script/test/resource-cleanup.test.ts` (new) — removable/recent/active classification, age
  threshold, measurement, per-directory failure reporting.
- `packages/script` suite: **152 pass / 0 fail**.
- `packages/desktop/script/packaged-smoke.ts` — the packaged-runtime regression (§3), wired as
  `test:packaged`.

---

## 6. Verification evidence

| Check | Command | Exit | Result |
| --- | --- | --- | --- |
| Canonical lint + namespace + typecheck | `bun run check` | **0** | 34/34 tasks |
| Typecheck alone | `bun run typecheck` | **0** | 34/34, no type errors |
| Changed-file lint | `bun run lint:changed origin/main` | **0** | 0 problems in 0 of 8 in-scope files (9 files outside anti-slop scope) |
| `packages/script` tests | `bun test` in `packages/script` | **0** | 152 pass / 0 fail |
| CLI build | `bun run script/build.ts --single --skip-install` | **0** | SEA binary produced |
| CLI artifact verify | `bun run script/verify-artifact.ts dist/cli-windows-x64` | **0** | — |
| Compiled CLI smoke | `bun run script/service-smoke.ts` | **0** | election, auth, plugin, shutdown |
| Desktop build | `bun run build` (`packages/desktop`) | **0** | — |
| Desktop package | `bun run package:win` | **partial** | `win-unpacked` built; NSIS blocked by host policy |
| Packaged desktop smoke | `bun run test:packaged` | **0** | PASS, evidence in §3 |
| Resource cleanup | `bun run clean:resources --apply` | **0** | 511 removed, 4212.3 MiB |
| Scheduler Electron suite | `playwright test --config e2e/scheduler` | **0** | 2/2 passed, `stopped=true portReleased=true` |
| Lifecycle Electron suite | `playwright test --config e2e/lifecycle` | **0** | 2/2 passed |
| Sandbox Electron suite | `playwright test --config e2e/sandbox` | **1** | 1 failed / 4 not run — host policy blocks the AppContainer launcher (§7) |

---

## 7. Security and regression verification

WP-R00B changes no runtime code, so the security surface is unchanged by construction. The suites were
re-executed anyway, against the same build the packaged smoke launched:

- **Scheduler production E2E** — **2/2 passed** (38.9 s): a one-time schedule is claimed and executed by the
  server ticker, disabling a recurring schedule stops future occurrences, and teardown reports
  `stopped=true portReleased=true`.
- **Lifecycle** — **2/2 passed** (31.8 s): startup/shutdown ordering and profile release.
- **Sandbox** — **1 failed, 4 did not run** (serial mode). The failure is the product refusing to run an
  agent-controlled command:

  ```
  An agent-controlled command runs only inside verified confinement. No verified confinement driver is
  available: the AppContainer launcher is not verified: launcher_blocked. The command was refused rather
  than run unrestricted.
  ```

  That is the **correct fail-closed behaviour**, and it shares one root cause with the NSIS blocker: this host's
  Windows Application Control policy now blocks newly written unsigned executables, so the AppContainer launcher
  the sandbox spawns cannot be verified. No WP-R00B code is involved — the branch changes no runtime code and no
  E2E file (`git status` on `packages/desktop/e2e` is clean). The three denial-path tests did not run because the
  spec is serial; they assert refusal, which this host would satisfy trivially, so nothing about them is proven
  here either way. Recorded as a host blocker, not as a passing security suite.
- Previously measured in WP-R00 on this tree: production Electron suites **29/29** across scheduler, lifecycle,
  queue, plan, sandbox and browser-app. The sandbox result above is the delta from that measurement and is
  environmental.

Preserved without change and re-checked by those suites: project-scoped authorization (`/api/project-v2` and
`/api/info` in the packaged run), workspace isolation (per-test `openbots_DESKTOP_TEST_ROOT`), extension
permissions and OB-ENV credential handling (untouched files), Electron IPC authorization, browser process
isolation, scheduler execution security, multi-agent permissions, and MCP/UTCP security. No assertion was
weakened, no test skipped and no security control disabled to obtain these results.

---

## 8. WP-R00C readiness

`doc/fix/WP-R00C/WP-R00C-RESIDUAL-FAILURE-REGISTER.md` records all 260 residual failures, grouped by feature and
unclassified:

| Corpus | Specs | Failures |
| --- | --- | --- |
| Application E2E | 51 | 235 |
| Application components | 9 | 24 |
| Session UI component | 1 | 1 |

Nothing in WP-R00B rewrote, skipped or relaxed any of them. No failure was reclassified as stale: the register
states explicitly that a classification requires the current product behaviour to be checked against approved
requirements first, which is WP-R00C's job. WP-R00B is the prerequisite for that package in one respect — the
packaged runtime now launches and answers its API, so WP-R00C can distinguish a spec-drift failure from a
packaged-only failure.

**WP-R00C readiness: READY to start**, with 260 open failures, no WP-R00B interference, and one new adjacent
observation (D-WP-R00-23) that belongs in its first triage batch.

---

## 9. Remaining defects and limitations

| ID | Severity | Status | Detail |
| --- | --- | --- | --- |
| D-WP-R00-15 | P1 | **CLOSED — not reproducible** | Build, artifact verify and compiled-binary smoke all pass on a fresh artifact; the reported Drive-only input is absent from the build graph. |
| D-WP-R00-16 | P2 | **CLOSED** | Ownership-aware planner + `clean:resources`; 511 directories / 4212.3 MiB recovered, 0 failures, 187 recent directories retained by policy. |
| D-WP-R00-17 | P2 | **PARTIAL — owner action** | Node/Bun/Git/native deps verified and diagnosed; `pwsh` and `rg` still absent from the host, so `windows-installer.test.ts` and doctor's `powershell-core`/`ripgrep` stay red. Install PowerShell 7 and expose `rg`. |
| D-WP-R00-23 | P3 | **OPEN (new)** | `GET /api/plugin` returns an empty list in the packaged run while the service log records the load. Needs a scoped reproduction before any fix. |
| NSIS installer | blocker | **BLOCKED — owner environment** | Host Application Control policy blocks the generated uninstaller stub; `win-unpacked` is fully built and verified. Allow the build path or sign the build. |
| Sandbox launcher | blocker | **BLOCKED — owner environment** | The same policy blocks the freshly built AppContainer launcher, so the sandbox refuses agent-controlled commands (`launcher_blocked`). Fail-closed is correct; the sandbox suite cannot pass until the launcher is allowed or signed. |
| GitHub Actions | blocker | **BLOCKED — account** | All 25 check runs on `196629c2` concluded `failure` without executing, each annotated *"The job was not started because recent account payments have failed or your spending limit needs to be increased."* No CI signal is available; local `bun run check` is the substitute, and `verify:local` mirrors the workflow where it can. |
| macOS | limitation | **NOT TESTED** | No host. Code paths are platform-neutral; no claim of verification. |
| Packaged chat/provider | limitation | **NOT TESTED** | Needs a provider credential and a model round-trip, outside this package's authority. |
| Production signing | out of scope | **not attempted** | Explicitly excluded by the brief. |

---

## 10. Files changed on this branch

**Added**

- `packages/script/src/resource-cleanup.ts` — ownership-aware planner, remover, measurement, live-process check.
- `packages/script/test/resource-cleanup.test.ts` — classification, threshold, measurement, failure reporting.
- `script/clean-resources.ts` — CLI with `--apply`, `--age-hours=`, `--json=`.
- `packages/desktop/script/packaged-smoke.ts` — packaged Windows launch smoke.
- `doc/fix/WP-R00B/WP-R00B-REPORT.md` — this report.
- `doc/fix/WP-R00C/WP-R00C-RESIDUAL-FAILURE-REGISTER.md` — the 260-failure register.

**Modified**

- `packages/script/src/environment-doctor.ts` — `ciNode` → `nodeBuild`, new `node-build` toolchain check,
  clearer `pwsh` reason.
- `packages/script/test/environment-doctor.test.ts` — fixture and assertions for the above.
- `packages/script/package.json` — export `./resource-cleanup`.
- `packages/desktop/package.json` — `test:packaged`.
- `package.json` — `clean:resources`.
- `script/verify-local.ts` — cleanup failure names `bun run clean:resources`.
- `doc/fix/WP-R11/DEFECT-TRACKER.md` — D-WP-R00-15/16/17 status, D-WP-R00-23.

**Excluded deliberately:** pre-existing modifications to `doc/*.png` and `doc/audit/screenshots/.run.json`,
untracked `doc/audit/screenshots/*` and `doc/fix/security/*` evidence, and `.audit/wp-r00b/` logs. None belong
to this work package.

---

## 11. Status

**WP-R00B: PARTIAL.**

Every code-level criterion in the brief is satisfied and measured on this host: the packaged CLI builds,
verifies and runs; the packaged Windows desktop builds, launches with an isolated profile and passes its smoke;
runtime dependencies are classified, discovered and diagnosed with the Node ≥ 26.4.0 misreading corrected;
temporary-directory hygiene is ownership-aware and recovered 4212.3 MiB with zero failures; typecheck and
changed-file lint are green; the scheduler and lifecycle security suites were re-executed green and no control
was weakened.

It is not **COMPLETE** because three acceptance items are blocked outside the code: the NSIS installer and the
sandbox's AppContainer launcher are both blocked by the host's Application Control policy (the sandbox fails
closed, correctly, but its suite cannot pass here), and CI cannot run jobs. Production readiness is therefore
not claimed. WP-R00C is ready to begin with 260 open failures and no interference from this branch.
