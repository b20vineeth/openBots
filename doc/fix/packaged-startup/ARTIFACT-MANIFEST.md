# Artifact manifest — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Built 2026-11-23 on Windows 10.0.26300 x64 from source
commit `34b21a54` plus the local staging steps below.

## 1. Build commands and durations

| Step | Command (from `packages/desktop`) | Exit | Duration |
| --- | --- | --- | --- |
| Prebuild | `bun run prebuild` | 0 | ~3 s |
| Bundle | `node ../../node_modules/electron-vite/bin/electron-vite.js build` | 0 | 15.4 s renderer, 1.3 s main, 21 ms preload |
| Package | `node ../../node_modules/electron-builder/out/cli/cli.js --win --config electron-builder.config.ts` | 0 | ~4 min (Electron download + 263 MB CLI copy + NSIS) |

The documented `bun run build` script fails on this worktree (`Cannot find module …packages/desktop/node_modules/electron-vite/bin/electron-vite.js`)
because the isolated linker hoists `electron-vite` to the root `node_modules`; the equivalent direct invocation above is
what was used (PKG-09).

## 2. Artifacts

| Artifact | Path | Size (bytes) | SHA-256 |
| --- | --- | ---: | --- |
| Windows installer (NSIS, one-click, per-user) | `packages/desktop/dist/openbots-desktop-win-x64.exe` | 263,649,233 | `83a827592613e4ed4ecd38648950e4e7f1bf3fdb8f57b3494772e804874752a5` |
| Block map | `packages/desktop/dist/openbots-desktop-win-x64.exe.blockmap` | 276,888 | — |
| Uninstaller | `packages/desktop/dist/openbots-desktop-win-x64.__uninstaller.exe` | — | — |
| Unpacked application | `packages/desktop/dist/win-unpacked/OpenBots Editor Dev.exe` | — | — |
| Bundled CLI | `dist/win-unpacked/resources/openbots-cli.exe` | 263,373,312 | — |
| CLI version stamp | `dist/win-unpacked/resources/openbots-cli.version` | 42 | `0.0.0-fix-OB-packaged-startup-202611221839` |
| Sandbox launcher | `dist/win-unpacked/openbots-sandbox.exe` | 39,424 | — |
| Sandbox manifest | `dist/win-unpacked/openbots-sandbox.exe.manifest.json` | 215 | — |

Version: desktop `2.1.4`; channel `dev`; OS win32-x64; signing status **unsigned local build** (electron-builder ran
`signtool` without a certificate and produced an unsigned artifact).

## 3. Contents check

Present and non-empty: `resources/app.asar`, `resources/app.asar.unpacked/node_modules/@lydell/node-pty-win32-x64/prebuilds/win32-x64/conpty/conpty.node`,
`resources/openbots-cli.exe`, `resources/openbots-cli.version`, `openbots-sandbox.exe` + manifest, `resources/icons/`.

Not present, by design or by omission — see `RELEASE-BLOCKERS.md`: no source repository contents, no `.env` files, no test
databases in the packaged resources (the asar is built from `out/**` and `resources/**` only).

## 4. Provenance

- Source commit: `34b21a54` (`docs(browser): verify the shipped browser and reconcile the reported E2E failures`).
- The CLI binary was built earlier in this worktree (`packages/cli/dist/cli-windows-x64`, 2026-11-22 12:40) with version
  `0.0.0-fix-OB-packaged-startup-202611221839`; it is not byte-identical to a CI release artifact and must not be
  presented as one.
- Installer is **unsigned**: launching it shows the Windows SmartScreen prompt. It is suitable for internal testing only.
