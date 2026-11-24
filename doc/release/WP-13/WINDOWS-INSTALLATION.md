# Windows installation

## Artifact

`OpenBots-<version>-win-x64.exe`. It is a per-user, one-click NSIS installer built from
`packages/desktop/electron-builder.config.ts`.

## Install

1. Download the installer and `SHA256SUMS.txt` from the approved draft release.
2. Verify the checksum in PowerShell:

   ```powershell
   Get-FileHash .\OpenBots-<version>-win-x64.exe -Algorithm SHA256
   ```

3. Verify the Authenticode publisher when a signed build is available:

   ```powershell
   Get-AuthenticodeSignature .\OpenBots-<version>-win-x64.exe | Format-List Status,SignerCertificate
   ```

4. Run the installer. It installs for the current user without administrator elevation.
5. Launch **OpenBots** from the Start menu.

The installer grants `ALL APPLICATION PACKAGES` and `ALL RESTRICTED APPLICATION PACKAGES` read/execute access to
the install directory, which Electron 44's renderer requires. It does not disable Smart App Control, Defender or
other Windows controls.

## Installed layout

- Application binaries: the per-user installation directory.
- User data: `%APPDATA%\<application-id>` (the Electron `appData` directory). On Windows this is the roaming
  profile location, not `%LOCALAPPDATA%`; the current implementation uses Electron's `appData` path.
- Project source files remain in the folders the user chose.
- Update downloads are held by `electron-updater` until installation.

The current development identity is `ai.openbot.desktop.dev`, beta is `ai.openbot.desktop.beta`, and production is
`com.openbots.editor`. The WP-13 target identity `ai.openbots.desktop` is **not applied** because it requires a
coordinated profile migration; see `DATA-MIGRATION.md`.

## Uninstall

Use **Settings → Apps → OpenBots → Uninstall** or the uninstaller in the installation directory. Uninstallation
removes application binaries, shortcuts, registration and update components. It preserves user projects and the
application profile by default, so conversations, credentials, knowledge entries and settings survive an
uninstall/reinstall.

No option to delete the application profile is exposed by the current installer; remove it manually only after
exporting anything you need.

## Verification status

The installer is built and inspected in this pass. A clean-machine install, launch, upgrade and uninstall were
**not executed** because this host is not a clean environment. Do not claim clean-install verification until that
run is recorded in `RELEASE-TEST-REPORT.md`.
