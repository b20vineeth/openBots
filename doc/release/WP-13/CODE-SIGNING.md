# Code signing

## Status

| Platform | Status | Evidence |
| --- | --- | --- |
| Windows Authenticode | **BLOCKED** | No Azure Artifact Signing account, certificate profile or credentials |
| macOS Developer ID | **BLOCKED** | No Apple Developer account or Developer ID Application certificate |

No certificate, key or token is stored in the repository. No signature was fabricated.

## Windows

`packages/desktop/electron-builder.config.ts` calls `script/sign-windows.ps1` from `win.signtoolOptions.sign`.
The script uses Azure Artifact Signing (formerly Trusted Signing) with RFC 3161 timestamping at
`http://timestamp.acs.microsoft.com`, and skips when the signing variables are absent.

Required GitHub secrets:

- `AZURE_CLIENT_ID`
- `AZURE_TENANT_ID`
- `AZURE_SUBSCRIPTION_ID`
- `AZURE_TRUSTED_SIGNING_ENDPOINT`
- `AZURE_TRUSTED_SIGNING_ACCOUNT_NAME`
- `AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE`

The repository already has a `sign-cli-windows` job in the upstream `publish.yml`; this repository's new
`release-desktop.yml` relies on the desktop packaging hook so the installer, application, CLI and sandbox launcher
are signed in the same packaging pass.

Verification:

```powershell
Get-AuthenticodeSignature .\OpenBots-<version>-win-x64.exe | Format-List Status,SignerCertificate
Get-AuthenticodeSignature '.\win-unpacked\OpenBots Editor.exe' | Format-List Status,SignerCertificate
Get-AuthenticodeSignature .\win-unpacked\resources\openbots-cli.exe | Format-List Status,SignerCertificate
Get-AuthenticodeSignature .\win-unpacked\openbots-sandbox.exe | Format-List Status,SignerCertificate
```

Production release requires every executable to report `Valid`. The draft workflow enforces that for `prod`.

### Windows Smart App Control

`openbots-sandbox.exe` previously triggered Smart App Control on a test machine. Signing is necessary but does not
immediately create SmartScreen reputation. Do not disable Smart App Control, Defender or other Windows controls.
Record the actual result on a clean machine. This pass did not have an SAC-configured machine.

## macOS

`packages/desktop/electron-builder.config.ts` uses the custom `macCodeSign` wrapper, hardened runtime, and separate
entitlements for the app and bundled CLI. The required identity is **Developer ID Application**.

Entitlements:

- `com.apple.security.cs.allow-jit` — Electron's V8 JIT.
- `com.apple.security.device.audio-input` — microphone access for supported voice flows.
- `com.apple.security.cs.disable-library-validation` — only for the bundled Bun CLI, which loads bun-pty's native
  library; it is not applied to the Electron app.

Sign nested executables and native libraries with the same identity, then verify:

```sh
codesign --verify --deep --strict --verbose=4 OpenBots.app
codesign --display --verbose=4 OpenBots.app
spctl --assess --type execute --verbose=4 OpenBots.app
```

## CI security

The new desktop workflow has `contents: read` by default, runs only on `workflow_dispatch`, and puts the write-capable
draft-release job behind the protected `release` environment. Signing credentials must be environment secrets, not
repository-wide pull-request secrets. The existing signing jobs in `publish.yml` remain gated to the upstream
repository and are not reachable here.
