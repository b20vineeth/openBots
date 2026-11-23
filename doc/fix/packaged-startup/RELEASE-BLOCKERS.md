# Release blockers — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Captured 2026-11-23.

## 1. Blocking a public release (ordered by severity)

| # | Blocker | Evidence | Owner |
| --- | --- | --- | --- |
| 1 | Packaged shutdown hangs: `app.close()` never completes in the close/relaunch scenario | `packaged.spec.ts:194`, 240 s timeout, `evidence/.audit-r06-packaged-e2e.log` | packaging |
| 2 | Backend does not survive the application's exit: its registration file is gone after quit, so no launch can reuse a service | `packaged.spec.ts:228` (`the profile's backend registration survived the quit` false) | packaging |
| 3 | Artifact is unsigned; SmartScreen blocks the installer and Smart App Control may refuse `openbots-sandbox.exe` | electron-builder ran `signtool` with no certificate; artifact manifest | release signing |
| 4 | No upgrade path verified against a real previous release | no prior artifact on this host; `UPGRADE-VERIFICATION.md` | release |
| 5 | macOS and Linux entirely unverified | no hosts; `MACOS-PACKAGING-REPORT.md`, `LINUX-PACKAGING-REPORT.md` | packaging |
| 6 | CI packaging verification unavailable (billing/execution restriction) | see `REPORT.md` §CI | infra |

## 2. Non-blocking but wrong (identity / branding, PKG-15)

| Item | Observed | Expected |
| --- | --- | --- |
| dev appId | `ai.openbot.desktop.dev` | `ai.openbots.desktop.dev` |
| beta appId | `ai.openbot.desktop.beta` | `ai.openbots.desktop.beta` |
| prod appId | `com.openbots.editor` | `ai.openbots.desktop` |
| protocol scheme | `openbots` (literal lists it twice: `["openbots", "openbots"]`) | `bots://` |
| metainfo filename | `ai.openbot.desktop.dev.metainfo.xml` | follows the appId |
| Windows install directory | `%LOCALAPPDATA%\Programs\@openbotsdesktop\` | a user-facing product folder (e.g. `OpenBots Editor Dev`), not the npm scope |
| CLI package metadata | `repository.url` still points at `github.com/anomalyco/openbots` | the OpenBots repository |

These are recorded, not changed: each one moves user data, the uninstall key, the deep-link handler or the registration
directory, so they need a migration decision and one coordinated change.

## 3. Environment notes

- `bun run build` fails on this worktree because `electron-vite` is hoisted to the root `node_modules` (PKG-09); the
  direct invocation works. This affects every developer using the isolated linker, not the release pipeline.
- `bun install --frozen-lockfile` was not re-attempted here; the previously reported `@sentry/server-utils` abort was
  observed in the browser worktree (WP-R05) and remains unexplained for a clean install.
- The NSIS intermittent build failure (PKG-08) did **not** reproduce: one packaging run, exit 0. One success does not
  establish the defect is gone.

## 4. What is genuinely fine

Packaging completes deterministically from a clean `out/` plus a staged CLI; the installer installs, launches, upgrades
and uninstalls under a temp profile; the packaged app carries its CLI, sandbox launcher and browser, and keeps hardened
renderer preferences.
