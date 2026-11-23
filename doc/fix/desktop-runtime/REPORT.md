# WP-R09B — Desktop runtime stabilization

Branch `fix/OB-desktop-runtime`, base `origin/main@43909072` (merge of PR #147 / WP-R09A).
Host: Windows 11 x64, Bun 1.4.4, Electron 44.9.1, ~3.5 GiB free RAM. Captured 2026-11-23.

**Status: PARTIAL — not VERIFIED.** The desktop runtime on `main` already carries the shutdown, ownership
and startup machinery this work package asks for, and it held up under repeated real launches. One
packaging defect was found and fixed. The remaining mandatory criteria (packaged installer lifecycle,
upgrade/data preservation, 160 stress iterations, macOS) are **not** met, and this report does not claim
them.

## 1. Prerequisite verification

| Check | Result |
| --- | --- |
| WP-R09A integrated | PR #147 merged as `43909072`; `doc/fix/repository-consolidation/REPORT.md` is on `main` |
| Latest `origin/main` fetched | `43909072` (merge of `fix/OB-repository-consolidation`) |
| `AGENTS.md` reviewed | root, `packages/app`, `packages/desktop` (tests are contracts; no test-only exports; no source-grep tests; run tests from the package directory) |
| Previous packaged verification reviewed | `doc/fix/packaged-startup/` — `DEFECT-TRACKER.md`, `RELEASE-BLOCKERS.md`, `READINESS.md`, `UPGRADE-VERIFICATION.md` |
| Existing fixes identified | PKG-01…PKG-15; P1/P2 (registration channel, duplicate backend) are merged and were re-verified here |
| Isolated worktree | `.worktrees/OB-wp-r09b` on `fix/OB-desktop-runtime` |
| Unrelated worktrees | untouched (66 registered worktrees, none modified) |

WP-R09A's remaining blockers (PowerShell 7 absent; GitHub Actions cannot start any job) are carried forward
unchanged and are reported in §12. They do not block the desktop runtime work itself.

## 2. What this work package changed

**One product change.** Everything else in the DR list was already implemented and was re-verified rather
than re-implemented, per the instruction to avoid duplicate development.

### B1 — A local CLI distribution the packager could not stage (DR-05, DR-07)

**Symptom.** The documented local packaging path
(`bun run build` in `packages/cli`, then `bun run build && bun run package` in `packages/desktop`) aborted in
`prebuild`:

```
ENOENT: no such file or directory, copyfile
  '...\packages\cli\dist\cli-windows-x64-baseline\bin\openbots.exe' -> 'resources/openbots-cli.exe'
```

**Root cause.** Two naming schemes describe the same artifact. The packaging map names the *published* npm
package for a target (`@openbots/cli-windows-x64-baseline` → directory `cli-windows-x64-baseline`), because
the x64 packages ship the CPU-compatibility (`baseline`) build. The CLI's own single-target development build
(`bun run build --single`) emits only the plain directory for the machine it runs on (`cli-windows-x64`).
`copyBuiltCliToResources` derived the directory from the package name alone, so a distribution that *did*
contain a usable CLI for this target was rejected, and the error named only the missing path.

CI is unaffected (`.github/workflows/publish.yml` builds every target, so both directories exist), which is
why this only ever surfaced for local packaging.

**Fix.** `resolveBuiltCliPackage` in `packages/desktop/scripts/utils.ts`:

- prefers the named package (the published variant);
- otherwise accepts the other variant of the **same os and cpu** — never another target;
- otherwise throws an actionable error naming the expected path and listing what the distribution contains.

No absolute paths, no environment-specific assumptions, and no change to what CI stages: when both
directories exist, the named one still wins.

**Regression test.** `packages/desktop/scripts/utils.test.ts` — 7 cases, table-style: named variant present,
plain variant only (the reproduced failure), both present (named wins), another target present (refused),
target directory without its binary, error names the available contents, empty distribution. **7 pass.**

**Not done:** the CLI build is still a separate step, and `bun run package` still requires a distribution.
Making `package` build the CLI itself would change the release contract and was out of scope.

## 3. Existing runtime mechanisms (re-verified, not rebuilt)

| Requirement (§4/§5/§6) | Implementation in `main` |
| --- | --- |
| Centralized bounded idempotent shutdown | `src/main/lifecycle/shutdown.ts` — single cached `run`, effects registered by owners, 10 s deadline, unfinished work named in the log |
| No recursive / indefinite quit | `lifecycle/index.ts` `before-quit` is prevented until shutdown settles, then re-issues `app.quit()`; `will-quit` reuses the cached run |
| Ownership without PID/port alone | registration file + port + image path (`e2e/support/backend.ts`; `ProcessLifecycle.inside`) |
| Stale registration | `registration-file.ts` derives the channel-preserving name; a missing registration re-recruits instead of duplicating |
| Duplicate launch | userData-scoped single-instance lock + written instance record + conflict dialog naming the holder; a second checkout gets an isolated profile |
| Startup phases / splash | renderer phase machine + native splash window with an error surface |
| Restore last conversation | `src/renderer/window/route-storage.ts` never restores Settings |

`ProcessLifecycle.record/sweep` (parent-gone reclamation) is **not** wired into any production path — its only
references are its own test. It is left unwired deliberately: the backend is a shared service that outlives
the application for reuse and authorized scheduler work, and a sweep would terminate exactly those services.
Wiring it needs an authorization marker on the ownership record, which does not exist yet (DR-06).

## 4. Verification executed

| Check | Command | Result |
| --- | --- | --- |
| Clean install | `bun install --frozen-lockfile` | exit 0, 2,610 packages, `bun.lock` unchanged |
| Packaged build | `openbots_CHANNEL=dev bun run build && bunx electron-builder --win --dir` | **exit 0** — `dist/win-unpacked` with staged CLI, version file, asar, sandbox launcher |
| Packaged benchmark | `bun run bench:startup -- --runs 3 --offline` | backend ready after B2; **BLOCKED** at `pwsh` window raiser |
| Desktop build | `bun run build` (`packages/desktop`) | **exit 0**, 12.06 s — PKG-09's `electron-vite` resolution failure does not reproduce |
| Desktop typecheck | `bun run typecheck` | ✓ no type errors, 2,864 files / 2 projects |
| Desktop unit tests | `bun test src test scripts` | **257 pass / 3 fail** — one `pwsh`-missing contract test, three module-load errors that pass standalone (DB-01, DB-02) |
| New regression test | `bun test scripts/utils.test.ts` | 7 pass |
| Lifecycle e2e (real app) | `bun run test:e2e:lifecycle`, then 5 repeats | 14 scenario executions: **13 pass, 1 fail** (first run after a fresh build only) |

The e2e launches the real Electron application against a throwaway profile and an isolated backend, drives
`app.quit()` from inside the main process, and asserts: the process exits by itself with code 0 inside 20 s,
no signal was needed, the backend is stopped, its port is bindable again, and the profile directory is gone.

## 5. Mandatory test scenarios (§12)

| Test ID | Scenario | Status |
| --- | --- | --- |
| RT-01 | Fresh application startup | **PASS** — 14 launches reached the interface on a clean profile |
| RT-02 | Normal application shutdown | **PASS** — 7/7 quits exited by themselves, code 0, ≤ 1.3 s of quit work observed |
| RT-03 | Repeated application restart | **PASS** — 5 consecutive relaunch cycles, each with its own port |
| RT-04 | Backend unexpected termination | Not run (no scenario in this package) |
| RT-05 | Application unexpected termination | **PASS with one flake** — SIGKILL of the main process, then teardown: 6/7 runs clean; first run after a fresh build failed with `EPERM` removing the profile |
| RT-06 | Stale backend registration recovery | Unit-covered (`registration-file.test.ts` 6 pass); no e2e scenario run |
| RT-07 | Duplicate application launch | Not run as an e2e scenario; unit-covered by `profile.test.ts` |
| RT-08 | Backend port conflict | Not run |
| RT-09…RT-11 | Shutdown during agent / script / browser execution | Not run |
| RT-12 | Scheduled background task preservation | Not run |
| RT-13 | Restore previous active conversation | Unit-covered (11 route-storage cases); not exercised end to end |
| RT-14 | Restore removed project safely | Not run |
| RT-15…RT-17 | Install / upgrade / uninstall | **Partially run** — unpacked packaged build produced (§9); benchmark launch blocked by `pwsh`; installer/upgrade **BLOCKED** |
| RT-18 | User data preservation | **BLOCKED** (depends on RT-16) |
| RT-19 | Backend process ownership protection | **PASS (unit)** — cleanup refuses a registration outside the profile, a mismatched port, and a pid whose image is outside the profile (`backend.test.ts` 5 pass, `profiles.test.ts` 10 pass) |
| RT-20 | Startup timeout and recovery | Unit-covered (phase machine, `state: "failure"` → recovery); not run as a scenario |
| RT-21 | Shutdown timeout and recovery | Unit-covered (`shutdown.test.ts`: a never-settling effect is cut at the deadline and reported); not run as a scenario |
| RT-22 | Cross-platform runtime verification | **BLOCKED for macOS** — no host |

## 6. The one failure observed, and what it means

First run after a fresh build (`out/` newly written, Electron freshly granted read/execute):

```
Error: EPERM, Permission denied: \?\C:\Users\…\Temp\openbots-settings-e2e-CkGTmU
  at removeProfile (e2e/support/backend.ts:267)
```

`removeProfile` retries for 15 s at 250 ms intervals and then reports instead of passing. On that run it
never succeeded. The immediate checks afterwards:

- `tasklist` — **no** `openbots-cli.exe` and **no** `electron.exe` remained;
- the profile directory was gone;
- the same suite then passed six consecutive times (14 minus this one failure), including the identical
  crash scenario in 1.2 s.

So no process survived the crash: a file handle on the freshly written tree outlived the 15 s window. This is
a **first-run flake in the teardown bound**, not an orphaned process, and it is recorded rather than papered
over by lengthening the timeout. A longer bound would hide a genuine leak just as well as this flake.

## 7. Resource and process cleanliness

After 14 real launches: no `openbots-cli.exe`, no `electron.exe`, no `openbots-settings-e2e-*` profile left in
`%TEMP%`. Every stop went through the ownership rule: registration path inside the profile, registered pid,
allocated port; escalation only to the pid this fixture launched, then its tree by pid (never by image name).

CPU, RSS and handle growth were **not** measured — that requires the packaged benchmark (§8).

## 8. Performance

**Not measured — blocked at the host, with the blocker named.** `bun run bench:startup` measures a packaged
build from spawn to restored tab. After fixing B2 (§9.1) the benchmark reached its warm-service stage and
reported the packaged backend ready (`service warm at http://127.0.0.1:14802`), then stopped in
`windowRaiser`:

```
error: Executable not found in $PATH: "pwsh"
  spawnargs: [ "-NoProfile", "-NonInteractive", "-File", "…/raise-window.ps1" ]
```

The harness raises the measured window with PowerShell 7, which this host does not have (the same blocker as
WP-R09A). No startup, shutdown or resource number is reported, because none was obtained.

## 9. Packaged application

A CLI distribution was built for this host (`packages/cli/dist/cli-windows-x64`, 252 MB), which exposed B1 and
allowed the staging defect to be fixed and proven. `openbots_CHANNEL=dev bun run build && bunx electron-builder
--win --dir` then produced `packages/desktop/dist/win-unpacked` containing:

| Artifact | Size | Check |
| --- | --- | --- |
| `resources/openbots-cli.exe` | 263,387,648 B | staged from the local distribution (the B1 path) |
| `resources/openbots-cli.version` | 41 B | version file written beside the binary |
| `resources/app.asar` | 244,638,643 B | main/renderer bundles |
| `openbots-sandbox.exe` | — | packaged launcher |
| `OpenBots Editor Dev.exe` | — | unpacked application |

Signing ran with no certificate (`signtool` with no identity), so the artifact is unsigned and internal-only,
as WP-13 assumes.

### 9.1 Result

**Packaging: PASS** (artifact produced by the documented commands after B1).
**Packaged launch measurement: BLOCKED** — the benchmark fixed under B2 reaches the packaged backend (which
registered and answered), then fails in its `pwsh`-based window raiser. The packaged application window was
therefore not driven in this session, and no packaged lifecycle claim is made.

B2 — the benchmark could not measure any non-release build. `bench-startup.ts` waited for a fixed
`service.json`, but the CLI names its registration after the build channel and writes it into the state
directory, so a branch build registered `service-fix-OB-desktop-runtime.json` and the bench waited forever.
The bench now reads every `service*.json` in its own isolated state directory (never another installation's),
verifies `/api/info` answers, and stops only the pids those files name. Verified by the run: `service warm at
http://127.0.0.1:14802`.

## 10. Application identity (§10) — reported, not migrated

Recorded in `doc/fix/packaged-startup/RELEASE-BLOCKERS.md` §2 and unchanged here:

| Item | Current | Approved target |
| --- | --- | --- |
| dev appId | `ai.openbot.desktop.dev` | `ai.openbots.desktop.dev` |
| beta appId | `ai.openbot.desktop.beta` | `ai.openbots.desktop.beta` |
| prod appId | `com.openbots.editor` | `ai.openbots.desktop` |
| protocol | `openbots` | `bots://` |
| metainfo filename | follows the current appId | follows the new appId |
| Windows install dir | `%LOCALAPPDATA%\Programs\@openbotsdesktop` | a user-facing product folder |

Migration risk: the appId is the userData directory name (`profile-migration.ts` already carries one identity
change and logs its outcome), the uninstall key, the deep-link handler registration and the Windows install
directory. All four move together and need a single coordinated change plus a data migration; doing it inside
a runtime-stabilization package would put user data at risk. No identity was changed here.

## 11. Modified files

| File | Change |
| --- | --- |
| `packages/desktop/scripts/utils.ts` | `resolveBuiltCliPackage` + `copyBuiltCliToResources` uses it (B1) |
| `packages/desktop/scripts/utils.test.ts` | new — 7 contract cases |
| `packages/desktop/scripts/bench-startup.ts` | reads the channel-named registration in its own state directory (B2) |
| `doc/fix/desktop-runtime/REPORT.md` | this report |
| `doc/fix/desktop-runtime/DEFECT-TRACKER.md` | DR-01…DR-14 with evidence |

## 12. Remaining blockers

| # | Blocker | Owner |
| --- | --- | --- |
| 1 | The unpacked packaged build was produced, but its window was never driven: the benchmark's `pwsh` window raiser is unavailable, so packaged quit (WP-R06 PKG-04) stays unverified | packaging |
| 2 | Installer install / upgrade / uninstall contracts need PowerShell 7 (`pwsh`), absent on this host | environment |
| 3 | Upgrade + user-data preservation need two release artifacts (N, N+1); none available | release |
| 4 | macOS and Linux: no hosts → BLOCKED, never PASSED | packaging |
| 5 | GitHub Actions still cannot start any job (account-level; newest successful run 2026-11-07) → no CI evidence for anything in this report | infra |
| 6 | Desktop package test gate is red on `main` for two pre-existing reasons (DB-01, DB-02) | test infra |
| 7 | Stress testing executed 14 of the 160 planned iterations | this package |

## 13. Completion criteria (§18)

| Criterion | State |
| --- | --- |
| Standard application build succeeds | **yes** — `bun run build` exit 0 |
| Startup is reliable | **yes for the dev build** (14/14 launches reached the interface) |
| Shutdown completes within documented bounds | **yes for the dev build** (10 s internal bound; observed quit work ≤ 1.3 s; 0 hangs) |
| No unauthorized or orphaned backend processes remain | **yes after every run** (process table empty; ownership rule enforced) |
| Application recovery works | **partial** — crash recovery verified, one first-run flake open |
| Packaged application lifecycle tests pass | **no/blocked** — see §9.1 |
| Existing user data is preserved | **unverified** — no upgrade run |
| Mandatory regression tests pass | **no** — DB-01/DB-02 are red on `main` before this branch |
| Required cross-platform verification complete | **no** — macOS blocked |

**Decision: WP-R09B is PARTIAL. It must not be marked VERIFIED, and WP-R09C must not start until the
packaged and upgrade criteria are met on a host that can run them.**
