# Changelog

All notable changes to OpenBots are recorded here. Versions follow semantic versioning. This project does not use
Changesets.

## Unreleased

### Added

- Dispatch-only Windows desktop release pipeline that builds an NSIS installer, verifies staged runtime components,
  writes `SHA256SUMS.txt`, and creates only a draft GitHub Release.
- `bun run verify:release` preflight for version, channel, update-feed and notarization invariants.
- Release engineering, build, installation, signing, notarization, update, channel, migration, security and
  third-party documentation under `doc/release/WP-13/`.
- Public distribution guidance under `docs/release/PUBLIC-DISTRIBUTION.md`.

### Changed

- Release versions now come from `openbots_VERSION` / the repository version instead of the legacy `OPENCODE_*`
  variables and an npm `@opencode/cli` lookup.
- Release channels normalize `prod` to `latest`; beta and dev remain preview channels.
- Installer artifact names include the release version: `OpenBots-<version>-<os>-<arch>.<ext>`.

### Known limitations

- WP-R11 is not accepted; quote draft isolation remains a P0.
- Windows and macOS signing credentials are unavailable; no signed artifact exists.
- macOS packaging, notarization and Gatekeeper verification are blocked.
- The target `ai.openbots.desktop` identity and `bots://` protocol require an approved profile migration and are not
  applied.
- Clean-machine installation, upgrade, auto-update and uninstall verification did not run.
