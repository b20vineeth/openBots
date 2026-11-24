# Automatic updates

## Existing implementation

WP-13 does not add a second updater. The client is `electron-updater` 6.8.9 behind
`packages/gui-extensions/src/updater/`:

- `platform.ts` calls `checkForUpdates`, downloads, and starts `quitAndInstall`;
- `machine.ts` owns the state machine, retry/resume and stale NSIS delta handling;
- `main.ts` loads only in packaged builds that update (`channel !== "dev"`);
- `section.tsx` exposes release-notes preference and check-for-updates in Settings;
- `renderer.tsx` exposes status, install action, titlebar indicator and What's New.

The CLI has its own `packages/cli/src/services/updater.ts` for installed CLI updates. It is separate from the
desktop updater and must not be conflated with it.

## Channels and feeds

| Channel | App ID | Feed |
| --- | --- | --- |
| dev | `ai.openbot.desktop.dev` | none (updater disabled) |
| beta | `ai.openbot.desktop.beta` | `https://openbots.ai/update/api/beta/desktop/openbots/` |
| prod | `com.openbots.editor` | `https://openbots.ai/update/api/latest/desktop/openbots/` |

`electron-updater.channel` is `latest`; beta and prod use different app IDs and feed URLs. `allowPrerelease` is
false, `allowDowngrade` is true for the client, and Windows update installation requires a valid publisher
signature outside `dev`.

The new GitHub release workflow uploads draft assets and `latest*.yml`, but the runtime feed is still the existing
generic HTTPS feed. GitHub Releases is currently a distribution/draft-review surface, not the live update feed.
Switching the feed requires signing, a published channel and an end-to-end update test; none are available.

## Security properties

- HTTPS generic feed.
- `win.verifyUpdateCodeSignature` is true for beta/prod.
- electron-updater validates `sha512` and size from `latest.yml`.
- Windows rejects unsigned packages outside `dev`.
- The updater does not install solely because a download completed; installation is user-triggered.
- Channel is fixed at build time; no in-app channel switch exists.

## Verification status

Unit tests cover the state machine. End-to-end check → download → integrity → install → restart → version check was
**NOT TESTED** because no signed beta/prod build, published feed or second version exists. Interrupted download,
tampered metadata, insufficient disk space, signature rejection and downgrade rejection are **NOT TESTED**.

## Active-task safety

`machine.ts` hands installation to `lifecycle.restart`, which shuts down the application through the normal lifecycle.
No explicit active-task/unsaved-artifact prompt exists in this path. Before enabling automatic installation, the
release owner must verify that active sessions, browser operations, approvals, scheduled work and unsaved artifacts
are handled by the existing shutdown/recovery path. That verification did not run.
