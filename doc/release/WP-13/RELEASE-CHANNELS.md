# Release channels

| Channel | Product name | App ID | Update feed | Data profile |
| --- | --- | --- | --- | --- |
| Development | OpenBots Editor Dev | `ai.openbot.desktop.dev` | disabled | `%APPDATA%\ai.openbot.desktop.dev` |
| Beta | OpenBots Editor Beta | `ai.openbot.desktop.beta` | beta generic feed | `%APPDATA%\ai.openbot.desktop.beta` |
| Stable | OpenBots Editor | `com.openbots.editor` | latest generic feed | `%APPDATA%\com.openbots.editor` |

The desktop channel is selected at build time with `openbots_CHANNEL=dev|beta|prod`. The release version channel is
`latest` for `prod`; `packages/script/src/version.ts` performs that normalization so a stable build cannot be
mis-versioned as a preview.

## Isolation

- Each channel has a distinct application ID, installer/application identity and userData directory.
- Beta and stable use distinct update feed URLs.
- The updater is disabled in `dev`.
- No in-app channel switch exists, so a user cannot accidentally cross channels.
- Side-by-side installation is possible because identities differ, but is not an approved user workflow.

## Known identity gap

The WP-13 target namespace is `ai.openbots.desktop` (with an `s`). The shipped identities are
`ai.openbot.desktop.*` and `com.openbots.editor`. Applying the target requires:

1. changing `APP_ID` and the builder `appId`;
2. migrating the existing profile directories to the new app-data path;
3. migrating installer/uninstall registration and protocol registration;
4. proving an upgrade and a rollback path.

That is a data-migration change, not a cosmetic rename. It is **BLOCKED** pending an approved migration; no identity
was silently changed in this pass.

The protocol is registered as `openbots://`, not the WP-13 target `bots://`. Changing it would break existing deep
links; it is deferred with the identity decision.
