# Linux packaging report — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Captured 2026-11-23.

## 1. Result: NOT VERIFIED (no host)

No Linux environment was available. No package was generated and no Linux behaviour was executed.

## 2. Configuration present

| Setting | Value |
| --- | --- |
| Targets | `AppImage`, `deb`, `rpm` |
| Executable name | appId with a trailing `.desktop` stripped (`linuxExecutableName`) so AppImageLauncher's `*.desktop` glob cannot match the ELF |
| Desktop entry | `desktopName: <appId>.desktop`, `syncDesktopName: true`, `StartupWMClass: <appId>` |
| deb/rpm extras | metainfo XML per channel; prod also ships the legacy `openbots-desktop.desktop` entry |
| rpm | `--rpm-rpmbuild-define=_build_id_links none` to avoid `.build-id` collisions with other Electron RPMs |
| package names | prod `openbots`, beta `openbots-beta`, dev `openbots-dev` |

## 3. Outstanding

Package generation, startup, CLI availability, native dependencies, project access, provider availability, browser
startup, backend lifecycle and shutdown are all unverified. Linux distribution support is not expanded in this work
package.
