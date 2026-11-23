# Windows installer report — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Host Windows 10.0.26300 x64. Captured 2026-11-23.

## 1. Build

```
cd packages/desktop
bun run prebuild                                                    # exit 0
node ../../node_modules/electron-vite/bin/electron-vite.js build    # exit 0
node ../../node_modules/electron-builder/out/cli/cli.js --win --config electron-builder.config.ts   # exit 0
```

`electron-builder` 26.15.7 produced `dist/openbots-desktop-win-x64.exe` (263,649,233 B, SHA-256
`83a827592613e4ed4ecd38648950e4e7f1bf3fdb8f57b3494772e804874752a5`) and `dist/win-unpacked/`. Target `nsis`,
`oneClick: true`, `perMachine: false`, custom `installer.nsh`. Signing ran `signtool` with no certificate configured →
the artifact is **unsigned**.

## 2. Installer end-to-end — PASSED

```
cd packages/desktop
openbots_E2E_INSTALLER=1 bun ../../node_modules/@playwright/test/cli.js test \
  --config e2e/browser/playwright.config.ts --grep "installer"
```

Exit **0**, **1 passed (2.7 min)**. Timeline from the run:

| Stage | Timestamp on the run clock | Result |
| --- | ---: | --- |
| Silent install into the per-user profile | 37.6 s | installed to `%LOCALAPPDATA%\Programs\@openbotsdesktop\OpenBots Editor Dev.exe` |
| Installer-launched instance starts, then stops with its backend | 45.1 s | pass |
| First launch reaches its interface with its own backend | 59.3 s | pass |
| Close of the first launch | 90.4 s | **1 backend still running** (service outlives the app) |
| First launch cleanup | 91.0 s | pass |
| Upgrade install over the existing installation | 109.1 s | pass |
| Upgraded launch reaches its interface | 121.7 s | pass |
| Close of the upgraded launch | 152.8 s | **1 backend still running** |
| Uninstaller | 161.2 s | pass |
| Post-uninstall state | 161.2 s | uninstalled with nothing left running |

The spec skips itself when the product is already installed on the machine and when `openbots_E2E_INSTALLER` is unset, so
it is safe to re-run; it uninstalls before it finishes.

## 3. What this proves

- The unsigned NSIS installer installs per-user without elevation, launches the app, upgrades over itself, and uninstalls
  cleanly with no process left behind.
- The installed app reaches its interface with its own backend (twice: fresh and upgraded).
- In the installed configuration the backend **does** survive the app's close, which is the behaviour `packaged.spec.ts`
  fails to observe from `dist/win-unpacked` (see `PROFILE-ISOLATION.md` §3 — the two runs differ in how the app is closed,
  which is exactly what needs diagnosing).

## 4. Not covered

| Item | State |
| --- | --- |
| Custom install location | not run (one-click NSIS installs to the default per-user path) |
| Paths containing spaces | **observed incidentally** — the install path contains none, but `@openbotsdesktop` is a scope-shaped folder name (see `RELEASE-BLOCKERS.md` §2) |
| Paths containing Unicode | not run |
| Administrator / per-machine install | not supported by this configuration (`perMachine: false`) |
| Installation cancellation | not run |
| Failure recovery after an interrupted install | not run |
| Desktop / Start-menu shortcuts, protocol registration, uninstall registration | not asserted |
| Intermittent NSIS memory-mapping failure (PKG-08) | **did not reproduce** in one run — one success does not clear it |
| SmartScreen / SAC prompts | expected for an unsigned build; not exercised on a SAC machine |

## 5. Install-directory observation

electron-builder derives the per-user directory from the package name `@openbots/desktop`, yielding
`%LOCALAPPDATA%\Programs\@openbotsdesktop\`. That is user-visible (Start-menu path, file explorer) and does not match the
product name, so it is recorded as a branding defect rather than a functional one.
