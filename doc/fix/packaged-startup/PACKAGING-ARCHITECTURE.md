# Packaging architecture — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Host Windows 10.0.26300 x64, Bun 1.4.4, Electron 44,
electron-builder 26.15.7. Captured 2026-11-23.

## 1. Pipeline as shipped

| Stage | Entry point | What it does |
| --- | --- | --- |
| Icons / metainfo | `packages/desktop/scripts/prebuild.ts` → `copy-icons.ts`, `copy-metainfo.ts` | stages `resources/icons` and the `*.metainfo.xml` for the channel |
| CLI staging | same file → `utils.copyBuiltCliToResources` / `downloadCliToResources` | copies `packages/cli/dist/<cli package>/bin/openbots.exe` to `resources/openbots-cli.exe` and writes `openbots-cli.version` |
| Bundling | `electron-vite build` (`out/main`, `out/preload`, `out/renderer`) | three Vite builds |
| Packaging | `electron-builder --config electron-builder.config.ts` | asar, extraResources, sandbox launcher, NSIS/DMG/AppImage+deb+rpm |
| Sandbox launcher | `beforePack` → `bun run --cwd packages/core build:sandbox-launcher`; `afterSign` → `SandboxManifest.provision` | compiles `openbots-sandbox.exe`, then records its SHA-256 manifest after signing |

`afterPack` verifies, per platform: the bundled CLI is a non-empty file of the right architecture, `openbots-cli.version`
is non-empty, `@lydell/node-pty-<os>-<cpu>/prebuilds/<os>-<cpu>/conpty.node` is non-empty and of the right architecture,
and on Windows grants `ALL APPLICATION PACKAGES` on the output directory (the Electron 44 renderer is an AppContainer).

## 2. Channels and identifiers

`resolveChannel()` accepts `dev`, `beta`, `prod` (and `latest` → `prod`), defaulting to `dev`.

| Channel | appId | productName | Protocol scheme |
| --- | --- | --- | --- |
| dev | `ai.openbot.desktop.dev` | OpenBots Editor Dev | `openbots` |
| beta | `ai.openbot.desktop.beta` | OpenBots Editor Beta | `openbots` |
| prod | `com.openbots.editor` | OpenBots Editor | `openbots` |

Channel also selects `icons/<channel>`, the metainfo filename, and (prod only) requires `openbots_CLI_DIST`.

## 3. Release-channel expectation vs configuration

The work package expects `bots://`, `ai.openbots.desktop`, `ai.openbots.desktop.dev` and `ai.openbots.desktop.beta`.
The configuration disagrees in three ways (recorded as PKG-15, not changed here):

1. dev/beta ids use the singular `openbot` (`ai.openbot.desktop.dev`), not `openbots`;
2. prod uses `com.openbots.editor` rather than `ai.openbots.desktop`;
3. protocol schemes are `openbots` and, in the config literal, listed twice (`["openbots", "openbots"]`) — no `bots`
   scheme at all.

Changing any of them moves `app.getPath("userData")`, the installer's uninstall key, the deep-link handler and the
backend registration directory, so it is a migration with user-data consequences, not a rename.

## 4. What the build produced here

See `ARTIFACT-MANIFEST.md`. Everything the architecture promises was present in `dist/win-unpacked`: the CLI, its version
file, the sandbox launcher and manifest, the asar, and node-pty's `conpty.node`.
