# macOS notarization

## Status: BLOCKED

No Apple Developer account, App Store Connect API key, notary credential or macOS host is available. No submission,
status check, log retrieval, ticket staple or Gatekeeper assessment was performed.

## Configuration

`electron-builder` is configured with `mac.notarize: true`. A signed macOS build uses an App Store Connect API key:

- `APPLE_API_KEY` — path to the `.p8` key;
- `APPLE_API_KEY_ID` — key identifier;
- `APPLE_API_ISSUER` — issuer UUID.

The key file must be created from a secret at runtime under `RUNNER_TEMP` and removed after the job. It must never be
committed or printed.

## Procedure on macOS

1. Sign the app and every nested executable with the Developer ID Application identity.
2. Build the DMG and ZIP.
3. Submit the signed app/DMG with `notarytool` (electron-builder invokes it through `notarize: true`).
4. Poll the submission until `Accepted`; on failure retrieve the notarization log.
5. Staple the ticket to the `.app` and, where applicable, the DMG.
6. Verify:

   ```sh
   spctl --assess --type execute --verbose=4 OpenBots.app
   xcrun stapler validate OpenBots.app
   ```

7. Install from the downloaded DMG under normal Gatekeeper conditions.

Do not tell users to disable Gatekeeper or remove quarantine attributes. Do not distribute an unnotarized build as a
public macOS release.

## Evidence required

- submission id and status;
- notarization log (redacted);
- `codesign --verify` output;
- `spctl` output;
- `stapler validate` output;
- Gatekeeper launch result on Apple Silicon and Intel.

All six are **NOT TESTED**.
