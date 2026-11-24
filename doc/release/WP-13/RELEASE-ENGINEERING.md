# WP-13 release engineering

Baseline `origin/main@9c1add58f7d4e9a2fa9838df1b34208df380ae2e`. Windows 11 x64. WP-R11 is **NOT READY**, so no
public release is approved.

## Components

| Component | Implementation |
| --- | --- |
| Desktop | Electron 44, built by `electron-vite` in `packages/desktop` |
| Backend | OpenBots server bundled into the CLI/runtime |
| CLI | Bun-compiled `packages/cli` binary staged as `openbots-cli.exe` / `openbots-cli` |
| Sandbox | `openbots-sandbox.exe` plus SHA-256 manifest beside the Windows executable |
| Background service | Existing scheduler/CLI service registration; not installed by WP-13 |
| Installer | `electron-builder` NSIS, per-user, one-click |
| Updater | `electron-updater` wrapped by `packages/gui-extensions/src/updater` |
| Release pipeline | `.github/workflows/release-desktop.yml`, dispatch-only |
| Distribution | Draft GitHub Release; publication remains manual |
| Marketplace | Separate work package; not part of this release |

## Release flow

1. Dispatch `release-desktop` with a version, `beta` or `prod`, and `create_draft`.
2. The pipeline runs `verify:release`.
3. It builds the CLI for the runner architecture, stages it into desktop resources, builds the desktop bundles,
   and packages an NSIS installer.
4. It verifies the staged CLI, version sidecar, sandbox launcher and installer checksum.
5. For `prod`, it rejects an installer whose Authenticode signature is not valid.
6. It uploads artifacts and, with approval, creates a **draft** GitHub Release. It never publishes a release.

The existing upstream `publish.yml` remains repository-gated to `anomalyco/openbots` and is not used here. The new
workflow is dispatch-only, so a branch push cannot publish.

## Why the pipeline is draft-first

WP-R11 has an unresolved quote-isolation P0 and blocked extension/sandbox gates. Signing credentials and a macOS
host are absent. A build may be produced for engineering verification, but Gate G (publication approval) is closed.

## Version source

`packages/script/src/index.ts` now reads `openbots_VERSION`, `openbots_CHANNEL`, `openbots_BUMP` and
`openbots_RELEASE`. `packages/script/src/version.ts` is the tested resolver:

- stable: repository version, or an explicit version; `prod` normalizes to the `latest` channel;
- preview: `0.0.0-<channel>-<run>`;
- bump: `major`, `minor` or `patch`;
- no `OPENCODE_*` variables and no npm `@opencode/cli` lookup.

## Artifact names

`OpenBots-${version}-${os}-${arch}.${ext}`. The version is part of the filename so draft assets cannot be confused
with another build. `latest.yml`, blockmaps and `SHA256SUMS.txt` travel with the installer.
