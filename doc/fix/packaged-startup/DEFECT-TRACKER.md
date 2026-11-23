# Consolidated defect tracker — packaged startup and installer (WP-F04)

Branch `fix/OB-packaged-startup`, base `origin/main@645147e8`.
Status: **Fixed** = implementation and tests verified on this host; **Baseline** = pre-existing,
reproduced on unmodified `origin/main`; **Open** = not fixed here; **Blocked** = cannot run here.

The approval package records its A-series in `doc/fix/script-approval-lifecycle/DEFECT-TRACKER.md` and
the sandbox package its D1–D16 series in `doc/fix/drive-lifecycle/DEFECT-TRACKER.md`. This file
continues the numbering for packaged startup.

## P-series — this work package

| ID | Severity | Defect | Root cause | Fix | Regression test | Status |
| --- | --- | --- | --- | --- | --- | --- |
| P1 | P0 | The packaged app never becomes backend-ready: the startup screen stays up, then "Couldn't start OpenBots" appears. The backend it started is healthy and registered the whole time | The CLI registers `service-<channel>.json` with the channel's case preserved, while the desktop recovered the channel from the version with `^0\.0\.0-([a-z][a-z0-9-]*)-`, which stops at the first upper-case letter. A `fix/OB-…` branch build therefore looked for `service-fix.json` — a file no CLI writes | `registration-file.ts` recovers the channel as everything between `0.0.0-` and the build stamp and sanitizes it exactly as the CLI does | `registration-file.test.ts` (6 pass, incl. branch channels and digit-ending channels); `packaged.spec.ts` PKG-01 fails before, passes after | Fixed |
| P2 | P0 | Duplicate backend processes: a new `serve --service` every 30 s for one application launch | Same as P1 — the client concluded no service was registered, so `shouldRecruit()` spawned another contender each `startupStallTimeout` while the previous one was serving | Fixed by P1 (discovery succeeds, `ensure()` reuses) | Observed in `openbots.log` before the fix; one reused process after; manual relaunch shows the same pid | Fixed |
| P3 | P1 | The packaged acceptance test hard-codes the release-channel registration name `service.json`, so it fails on any branch build for a reason that is not a defect | Test assumption | The test derives the name from the packaged CLI's version file with the same function as the application | `packaged.spec.ts` profile-isolation scenario | Fixed |
| P4 | P2 | Playwright's `app.close()` hangs against the packaged build (relaunch scenario hit its 240 s budget; profile-isolation scenario saw the registration removed after close) | Not determined. A user-level close (`CloseMainWindow`) exits within 15 s and keeps the backend and its registration; only the CDP-driven quit path shows the hang | None yet — product behaviour verified manually | Manual evidence in `REPORT.md` §8 | Open (blocked) |
| P5 | P1 | NSIS `Internal compiler error #12345: error creating mmap` reported on an earlier host | Not reproduced here. Two full `package:win` runs (including NSIS compression) succeeded | Nothing changed in the packaging configuration to make it pass | Two exit-0 builds; checksums in `REPORT.md` §6 | Not reproduced (open) |
| P6 | P2 | `bun install --frozen-lockfile` aborts in a fresh worktree: `failed to link package: @sentry/server-utils@10.73.0 (copyfile)` | Bun's default (isolated) linker on this host; the same package links and installs under `--linker=hoisted` | Local workaround: `--linker=hoisted`; `bun.lock` restored afterwards | 2,203 packages installed, exit 0 | Open (host/toolchain) |
| P7 | P2 | `bun run lint:changed origin/main` aborts before linting: `SyntaxError: JSON Parse error: Unexpected EOF` at `script/lint-changed.ts:47` | The script's own JSON read | None in this package | Reproduced twice | Open (tooling) |
| P8 | P2 | `bun run check` cannot run on this host (`oxlint` allocator panic) | Host memory, carried from approval package A8 | None possible in the repository; `bun typecheck` used instead | `bun typecheck` clean in `packages/desktop` | Open (host blocker) |

## Carried forward (not re-tested here)

| ID | Defect | Status |
| --- | --- | --- |
| D09 | Installer ACL grants (`S-1-15-2-1`, `S-1-15-2-2`) and `afterPack` grant for the unpacked build | Fixed in packaging before this package; unchanged here |
| D20 | CI blocked before starting (billing annotation) | Open; all evidence is local |
| WP-F03 A1–A11 | Approval lifecycle fixes | Unmerged; not part of this branch's base |

## Verification summary

| Area | Evidence |
| --- | --- |
| Packaged startup | PKG-01 pass, 28.2 s on `dist/win-unpacked` (fail, 1.8 min on the unfixed code) |
| Backend readiness | `service ready` with `probed: true`; `/api/info` pid+version match unchanged |
| Restart / reuse | manual: 40 ms warm relaunch, same backend pid, no second backend |
| Process cleanup | 0 `openbots-cli.exe` left after stopping every profile through its own `service stop` |
| Installer build | two exit-0 NSIS builds; artifact checksums in `REPORT.md` §6 |
| Unit tests | `registration-file.test.ts` 6 pass / 0 fail |
| Typecheck | `packages/desktop` clean (2,864 files) |
| Not run | installer E2E, packaged smoke suite, 20× repetition, security suites, `bun run check`, macOS |

## PKG series — WP-R06 (base `origin/main@34b21a54`, host Windows only)

Closed = reproduced and now passing; Open = confirmed, not fixed; Blocked = cannot be exercised on this host;
Not reproduced = the reported failure did not recur in this run.

| ID | Issue | Status after WP-R06 | Evidence |
| --- | --- | --- | --- |
| PKG-01 | Duplicate backend startup | **Closed for this build** — one backend per launch; registration is looked up by the channel-derived filename | `background-service.ts:44-53`, packaged E2E |
| PKG-02 | Incorrect registration channel parsing | **Closed** — case preserved, release channels share `service.json`, branch channels sanitized (`fix-OB-packaged-startup`), unit-tested | `registration-file.ts`, `registration-file.test.ts` |
| PKG-03 | Missing packaged CLI executable | **Closed** — `resources/openbots-cli.exe` 263,373,312 B + version file; packaged scenarios pass | `ARTIFACT-MANIFEST.md` |
| PKG-04 | Application shutdown instability | **Open** — `app.close()` hangs 240 s in the close/relaunch scenario | `PROFILE-ISOLATION.md` §4 |
| PKG-05 | Playwright application close hanging | **Open** — same hang; installed-layout run closes fine, so it is path-specific | `WINDOWS-INSTALLER-REPORT.md` §2 |
| PKG-06 | Application profile isolation | **Partial** — per-profile registration written, machine file untouched; backend does not survive quit from `win-unpacked` | `PROFILE-ISOLATION.md` §1-3 |
| PKG-07 | Installer end-to-end verification incomplete | **Closed for Windows** — install → launch → upgrade → uninstall passed (2.7 min) | `WINDOWS-INSTALLER-REPORT.md` |
| PKG-08 | NSIS installer intermittent failure | **Not reproduced** — one build, exit 0; not evidence of a fix | `evidence/.audit-r06-package.log` |
| PKG-09 | Bun dependency linker incompatibility | **Open (toolchain)** — `bun run build` cannot find hoisted `electron-vite`; direct invocation documented | `REPORT.md` §1 |
| PKG-10 | Missing packaged runtime dependencies | **Closed for Windows** — CLI, version, sandbox launcher + manifest, `conpty.node`, asar all present and size-checked | `afterPack` verifications, artifact manifest |
| PKG-11 | Upgrade and migration verification | **Blocked** — installer performs an in-place upgrade, but no data-preservation matrix was run | `UPGRADE-VERIFICATION.md` |
| PKG-12 | User data preservation | **Blocked** — depends on PKG-11 | same |
| PKG-13 | Packaged sandbox enforcement | **Partial** — launcher packaged and manifested; no runtime enforcement run, SAC path untested | `PACKAGED-SECURITY.md` |
| PKG-14 | macOS packaging verification | **Blocked** — no host | `MACOS-PACKAGING-REPORT.md` |
| PKG-15 | Application branding inconsistencies | **Open** — `ai.openbot.desktop.*` vs `ai.openbots.desktop.*`, prod `com.openbots.editor`, duplicate `openbots` scheme with no `bots://`, install dir `%LOCALAPPDATA%\Programs\@openbotsdesktop` | `RELEASE-BLOCKERS.md` §2 |
| PKG-16 | Release artifact reproducibility | **Partial** — one successful build with recorded checksum; the local CLI binary is not a CI artifact | `ARTIFACT-MANIFEST.md` §4 |
| PKG-17 | CI packaging verification blocked | **Blocked** — billing/execution restriction | `REPORT.md` §6 |
