# Desktop runtime defect tracker — WP-R09B

Branch `fix/OB-desktop-runtime`, base `origin/main@43909072` (merge of PR #147, WP-R09A).
Host: Windows 11 x64, Bun 1.4.4, Electron 44.9.1. Captured 2026-11-23.

Status vocabulary, unchanged from the earlier packages:

- **Verified** — behaviour observed on this host with the command cited.
- **Implemented** — the mechanism exists in `main` and is covered by a unit/e2e test that was run here.
- **Open** — a defect that reproduces or is provably absent.
- **Blocked** — cannot be exercised on this host.
- **Not measured** — no evidence either way; never reported as passing.

## DR-series — this work package

| ID | Defect | Finding | Evidence | Status |
| --- | --- | --- | --- | --- |
| DR-01 | Application shutdown hangs | Bounded, idempotent, single-flight shutdown already exists: `Shutdown.run` is `Effect.cached`, `before-quit` is prevented until it settles, and the whole set is cut off at 10 s with the still-pending count logged. 14 real quit/crash iterations on the dev build ended the process by itself; none approached the 20 s bound | `src/main/lifecycle/shutdown.ts`, `shutdown.test.ts` (3 pass), `e2e/lifecycle/quit.spec.ts` | **Implemented + verified (dev build)**; packaged reproduction open (WP-R06 PKG-04/P4) |
| DR-02 | Backend remains after shutdown | The backend is a *shared service* by design (`client.Service.ensure`), and the desktop never stops it on quit — reuse across launches and authorized scheduler work depend on that. Ownership is proven by registration file + port + image, never by name | `src/main/service/background-service.ts:44`, `e2e/support/backend.ts` (`stopOwnedService`) | **By design**, not a defect as written; "unauthorized backend" cannot be established from the current record (see DR-06) |
| DR-03 | Duplicate backend and CLI processes | Fixed in `main` before this package: the registration name is derived with the build's channel case preserved (P1) and `ensure()` reuses a healthy service (P2). Every e2e launch here logged one registered pid | `src/main/service/registration-file.ts`, `registration-file.test.ts` (6 pass), e2e backend logs | **Implemented + verified** |
| DR-04 | Unreliable startup readiness | Readiness is a registration probe (`sidecarProbe`) plus a bounded `ensure()`; the splash is a separate native window with its own phase machine and error surface | `background-service.ts:96`, `src/renderer/startup/phase.test.ts` (5 pass), `test/startup-splash.test.ts` (5 pass standalone) | **Implemented**; end-to-end readiness not re-timed here (DR-09) |
| DR-05 | Electron build dependency resolution | Two parts. `bun run build` succeeds from a clean worktree install; PKG-09's "cannot find hoisted electron-vite" no longer reproduces because the script invokes the package-local `node_modules/electron-vite/bin`. But `prebuild` aborted copying the CLI: the packager demanded `cli-windows-x64-baseline` while the CLI's single-target build emitted `cli-windows-x64`. Fixed with `resolveBuiltCliPackage` (named variant preferred, same-target variant accepted, another target refused, actionable error) | `bun run build` exit 0; `scripts/utils.test.ts` 7 pass; packaged build exit 0 | **Fixed (B1)** |
| DR-06 | Stale backend registration | Two mechanisms exist and disagree. The registry lookup handles a missing/stale registration at launch (reuse or recruit). `ProcessLifecycle.record/sweep` — which reclaims a service whose parent is gone — is referenced **only by tests**, so nothing writes or sweeps that record. Wiring it blindly would kill the scheduler-surviving service DR-02 relies on | `packages/core/src/process/lifecycle.ts`, `packages/core/test/process-lifecycle.test.ts` (only callers) | **Open** — recoverable infrastructure, deliberately left unwired without an authorization marker |
| DR-07 | Packaged application lifecycle failures | The unpacked packaged build now completes (`dist/win-unpacked`: staged CLI, version file, asar, sandbox launcher, unsigned). Its launch cannot be measured: after the benchmark registration fix (B2) the packaged backend registers and answers, then the bench's `pwsh` window raiser fails | `REPORT.md` §9.1 | **Packaging verified; packaged lifecycle BLOCKED** |
| DR-08 | Application crash recovery | Crash teardown verified 13 of 14 iterations. The first run after a fresh build failed: `rmSync` of the throwaway profile returned `EPERM` for the full 15 s retry window, then succeeded on the next run with the same binaries. No process survived — the handle was an antivirus/ACL hold on the freshly built tree | `e2e/lifecycle/lifecycle.spec.ts`, `e2e/support/backend.ts:260-275`, `REPORT.md` §6 | **Partial** — recovery works; first-run flake open |
| DR-09 | Slow application startup | `bench:startup` measures a *packaged* build only. It also could not run on any non-release build (fixed as B2: it waited for a fixed `service.json` while the CLI registers `service-<channel>.json` in the state directory). With that fixed it reaches the packaged backend, then stops in its `pwsh` window raiser | `scripts/bench-startup.ts`, `REPORT.md` §8 | **Not measured — BLOCKED (`pwsh`)** |
| DR-10 | Application upgrade and data preservation | Requires N and N+1 packaged builds; WP-R06 already records the matrix as blocked for the same reason | `doc/fix/packaged-startup/UPGRADE-VERIFICATION.md` | **Blocked** |
| DR-11 | Memory and resource leaks | No orphaned `openbots-cli` or `electron` process and no leftover profile after 14 real iterations (process table checked after each run). CPU/RSS/handle growth not instrumented | e2e runs, `tasklist`, profile sweep | **Partial** — process cleanup verified, growth not measured |
| DR-12 | Windows and macOS compatibility | Windows exercised (dev build, packaging attempt). No macOS host exists | — | **Windows partial; macOS BLOCKED** |
| DR-13 | Last active project and chat restoration | The desktop startup route persists the session destination and never restores Settings; a Settings-only route falls back to the workspace | `src/renderer/window/route-storage.test.ts` (11 pass) | **Implemented** (unit); not exercised against a packaged restore |
| DR-14 | Multiple application instance handling | Single-instance lock scoped to userData, a written instance record, and a conflict message naming the holder; a second checkout takes an isolated profile instead of fighting for the lock | `src/main/lifecycle/profile.ts`, `profile.test.ts`, `configure.ts:acquireApplicationLock` | **Implemented**; RT-07 not run as an e2e scenario |

## Baseline failures found in the desktop package (pre-existing, not caused here)

| ID | Failure | Cause | Status |
| --- | --- | --- | --- |
| DB-01 | `installer grants sandbox access without changing unrelated permissions` fails with `ENOENT: pwsh` | PowerShell 7 is not installed on this host; the installer contract test shells out to `pwsh` | **Blocked (environment)** — same blocker as WP-R09A |
| DB-02 | `bun test src test scripts` reports 3 failures / 3 module-load errors, of which `test/startup-splash.test.ts` passes 5/5 when run alone | Electron 44's entry point is ESM-only enough that an earlier test file's `mock.module("electron")` does not cover a later static import inside one Bun process | **Open (test isolation)** — not fixed by weakening the test |

## Carried forward from WP-R06 (unresolved, unchanged here)

| ID | Defect | Status |
| --- | --- | --- |
| PKG-04 / P4 | Packaged `app.close()` (CDP quit path) hangs for 240 s | Open — needs a packaged build to reproduce |
| PKG-11 / PKG-12 | Upgrade and user-data preservation matrix never executed | Blocked |
| PKG-15 | Identity: `ai.openbot.desktop.*` vs `ai.openbots.desktop.*`, prod appId `com.openbots.editor`, `openbots` scheme with no `bots://` | Open — decision + migration required |
| PKG-17 / D20 | CI cannot run any job (billing/execution restriction) | Blocked (account) |
