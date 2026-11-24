# macOS installation

## Status: BLOCKED

No macOS host, Apple Developer account, Developer ID Application certificate or notarization credential is
available in this environment. No `.app`, DMG, ZIP, signature or notarization ticket was produced.

## Targets

`packages/desktop/electron-builder.config.ts` configures:

- `dmg` and `zip` for update support;
- hardened runtime;
- `resources/entitlements.plist` for the app and `resources/entitlements.cli.plist` for the bundled CLI;
- notarization.

Apple Silicon (`arm64`) and Intel (`x64`) must be built and verified separately. A universal binary is not claimed.

## Build on macOS

```sh
bun install --frozen-lockfile
bun run verify:release
cd packages/cli
bun run script/build.ts --single --skip-install
cd ../desktop
export openbots_CLI_DIST="$(cd ../cli/dist && pwd)"
export openbots_CHANNEL=prod
export openbots_VERSION=2.1.4
bun ./scripts/prepare.ts
bun run build
bun run package:mac
```

A signed build additionally requires `CSC_LINK`/`CSC_KEY_PASSWORD` or a keychain identity, and the Apple API key
variables listed in `CODE-SIGNING.md`.

## Install

1. Download the DMG and `SHA256SUMS.txt`.
2. Verify the checksum: `shasum -a 256 OpenBots-<version>-mac-arm64.dmg`.
3. Verify the signature: `codesign --verify --deep --strict --verbose=4 OpenBots.app`.
4. Verify notarization: `spctl --assess --type execute --verbose=4 OpenBots.app`.
5. Open the DMG, drag **OpenBots** to Applications, and launch it normally.

Do not instruct users to disable Gatekeeper or remove quarantine attributes.

## User data

The approved location follows Electron's `appData` (`~/Library/Application Support/<application-id>`). The current
identity and the target identity are described in `DATA-MIGRATION.md`. Do not place mutable user data inside the
application bundle.

## Verification checklist

Build, signature, notarization, Gatekeeper launch, backend startup, CLI version, sandbox, onboarding, project
creation, provider configuration, task execution, browser automation, screenshots, notifications, background
execution, restart, persistence, removal, and project-file preservation must be recorded for both architectures.
None ran in this pass.
