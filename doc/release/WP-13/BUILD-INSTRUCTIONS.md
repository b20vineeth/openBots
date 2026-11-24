# Build instructions

## Requirements

- Windows 10/11 x64 for the Windows installer.
- Bun `1.4.4` (declared in the root `packageManager`).
- Node 24 for Electron tooling.
- Visual Studio Build Tools with the Windows SDK, for `openbots-sandbox.exe` and native modules.
- macOS 13+ with Xcode command-line tools and a Developer ID certificate for a signed macOS build.
- No Bun, Node, Git or package manager is required on an end user's machine.

## Install dependencies

From the repository root:

```sh
bun install --frozen-lockfile
```

Do not use a different lockfile or install only the desktop package; the CLI build needs workspace dependencies.

## Release preflight

```sh
bun run verify:release
```

This checks that the desktop, CLI and server package versions agree, that artifact names carry the version, that
beta/prod update feeds use HTTPS, that Windows update signature verification is enabled outside `dev`, and that
macOS hardened runtime/notarization are configured.

## Windows production-mode package

```powershell
$env:openbots_CHANNEL = "prod"
$env:openbots_VERSION = "2.1.4"

# 1. Build the CLI for this machine.
cd packages/cli
bun run script/build.ts --single --skip-install

# 2. Stage it and build the desktop bundles.
cd ../desktop
$env:openbots_CLI_DIST = (Resolve-Path ../cli/dist).Path
bun ./scripts/prepare.ts
bun run build

# 3. Package the NSIS installer.
npx electron-builder --win --x64 --publish never --config electron-builder.config.ts
```

The unsigned local installer is written under `packages/desktop/dist/`. A CI build signs through
`script/sign-windows.ps1` when the Azure Artifact Signing variables are present; without them the script prints a
skip and the artifact remains unsigned.

## Verify the package

```powershell
Get-FileHash packages/desktop/dist/*.exe -Algorithm SHA256
Get-AuthenticodeSignature packages/desktop/dist/*.exe | Format-List
Get-ChildItem packages/desktop/dist/win-unpacked/resources
```

`win-unpacked` must contain `openbots-cli.exe`, `openbots-cli.version`, `app.asar`, and the sandbox launcher plus
manifest beside the application executable.

## macOS

macOS packaging is not supported from Windows. Use a macOS host:

```sh
CSC_LINK=/secure/path/DeveloperIDApplication.p12 \
CSC_KEY_PASSWORD=... \
APPLE_API_KEY=/secure/path/AuthKey.p8 \
APPLE_API_KEY_ID=... \
APPLE_API_ISSUER=... \
openbots_CHANNEL=prod openbots_VERSION=2.1.4 bun run package:mac
```

The command is documented but **BLOCKED** here because no macOS host or Apple credentials are available.
