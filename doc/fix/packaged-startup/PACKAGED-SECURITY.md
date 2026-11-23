# Packaged security — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Captured 2026-11-23. Code-level review plus the packaged
scenarios that ran; no penetration test.

## 1. Verified in the packaged build

| Control | Evidence |
| --- | --- |
| Hardened renderer preferences survive packaging | packaged E2E `the window the packaged build shows keeps the hardened preferences` — **pass** (`contextIsolation`, `sandbox`, no `nodeIntegration`) |
| Embedded browser ships inside the asar | packaged E2E `the packaged build carries the embedded browser and its extensions host` — markers `browser-bar`, `browser.pane.unavailable`, `browser_tabs_open` present — **pass** |
| Sandbox launcher is packaged and manifested | `dist/win-unpacked/openbots-sandbox.exe` (39,424 B) + `.manifest.json` (215 B); `afterSign` provisions the SHA-256 manifest, and the driver refuses a launcher whose hash does not match |
| CLI bundled and architecture-checked | `resources/openbots-cli.exe` 263,373,312 B, non-empty, `NativeArch.verify` runs in `afterPack` |
| node-pty native addon present and verified | `resources/app.asar.unpacked/…/@lydell/node-pty-win32-x64/prebuilds/win32-x64/conpty/conpty.node` |
| AppContainer ACL granted | `afterPack` runs `icacls … /grant *S-1-15-2-1:(OI)(CI)(RX) /T` on the output directory |
| No certificate or node-integration weakening in packaging config | `electron-builder.config.ts` contains no `webSecurity:false`, no `NODE_OPTIONS`, no certificate exceptions |

## 2. Not verified

- Project-scoped authorization, filesystem sandbox enforcement, network and subprocess restrictions, script approval,
  plugin authorization and tool permissions **inside the installed app** — these need a live agent run against the
  packaged build (WP-R02/R03 own the enforcement evidence).
- Credential protection in the packaged app (OB-ENV key storage location, DPAPI/Keychain binding).
- Windows Smart App Control interaction with `openbots-sandbox.exe`: the local installer is **unsigned**, so SAC may
  refuse it. No SAC-configured machine was available, so the required accurate-error path was not exercised.

## 3. Signing-dependent risk

Because the artifact is unsigned, an installed user on a SAC-enforced machine may see the sandbox launcher blocked. The
product must then report an accurate error and **not** silently run outside the sandbox. That behaviour exists in the
driver's design but is unverified here; signing requirements are listed in `RELEASE-BLOCKERS.md`.
