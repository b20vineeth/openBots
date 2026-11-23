# macOS packaging report — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Captured 2026-11-23.

## 1. Result: NOT VERIFIED (no host)

No macOS machine, runner or signing identity was available. Nothing in this report was executed; it records the
configuration that exists so the gap is explicit.

## 2. Configuration present in `electron-builder.config.ts`

| Setting | Value |
| --- | --- |
| Targets | `dmg`, `zip` |
| Hardened runtime | `true` |
| Gatekeeper assessment | `false` |
| Entitlements | `resources/entitlements.plist`; CLI gets `resources/entitlements.cli.plist` (bun-pty native library) |
| Notarization | `notarize: true` (requires Apple credentials; not attempted) |
| Category | `public.app-category.developer-tools` |
| CLI | `Contents/Resources/openbots-cli`, `chmod 0o755`, ad-hoc `codesign --force --sign -` in `prepareCli` |
| Architecture | `--arm64` sets Electron while `openbots_CLI_TARGET` sets the CLI; `afterPack` throws when they disagree |

## 3. Required verification, all outstanding

Application bundle structure; DMG creation; install; startup; native runtime dependencies (`bun-pty` .dylib); CLI
architecture (Apple Silicon vs Intel); executable permissions; browser components; provider discovery and model selector;
window controls; font rendering; project folder selection; Keychain-backed credential storage; shutdown; upgrade.

The previously reported macOS provider/model visibility issue cannot be investigated without a packaged macOS build.

## 4. Signing boundary

Final signing and notarization belong to the separately approved release-signing work package. An unsigned developer DMG
that launches is not a distributable macOS build, and nothing here claims otherwise.
