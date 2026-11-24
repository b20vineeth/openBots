# WP-13 release test report

Executed 2026-11-24 on Windows 11 x64, build `10.0.26300.9974`, Bun 1.4.4. Baseline
`origin/main@9c1add58f7d4e9a2fa9838df1b34208df380ae2e`.

## Result

**BLOCKED.** Packaging is reproducible on Windows x64 and the unsigned installer was exercised on this host.
WP-R11 is not accepted, no production signature exists, macOS has not been built, and the live update feed was not
switched. The installer run below is controlled-host verification, not a clean-VM acceptance run.

## Exact commands and results

| Command | Exit | Result |
| --- | --- | --- |
| `bun run check` | 0 | 34/34 typecheck tasks successful; 0 errors; 4,807 lint warnings; 40.05 s |
| `bun run verify:release` | 0 | Preflight passed for `2.1.4`; dev/beta/prod artifact names, HTTPS feeds, signature policy and notarization config checked |
| `cd packages/script && bun test test/version.test.ts` | 0 | **9 pass, 0 fail**, 18 expectations, 102 ms |
| `cd packages/desktop && bun test electron-builder.config.test.ts` | 0 | **13 pass, 0 fail**, 233 expectations, 831 ms |
| `cd packages/desktop && bun check --no-script -b` | 0 | No type errors in 2,876 files across 2 projects, 2.11 s |
| `python -c "yaml.safe_load(open('.github/workflows/release-desktop.yml'))"` | 0 | Workflow YAML parses |
| `bunx playwright test ... packaged.spec.ts -g "packaged application starts"` | 0 | **1 passed**, 27.9 s |
| `bunx playwright test ... packaged.spec.ts -g "hardened preferences"` | 0 | **1 passed**, 22.0 s |
| `openbots_E2E_INSTALLER=1 openbots_CHANNEL=prod bunx playwright test ... installer.spec.ts` | 0 | **1 passed**, 2.5 min; install, launch, reinstall, upgraded launch, uninstall |

The root `bun test` invocation is intentionally blocked by this repository's test-runner guard
(`do-not-run-tests-from-root`); package-scoped commands above are the supported form.

## Windows package

| Item | Observed value |
| --- | --- |
| CLI build | `openbots_CHANNEL=prod openbots_VERSION=2.1.4 bun run script/build.ts --single --skip-install`; exit 0 |
| Bundled CLI version | `openbots v2.1.4` |
| CLI sidecar | `2.1.4` (no trailing newline) |
| Installer | `packages/desktop/dist/OpenBots-2.1.4-win-x64.exe` |
| Installer size | 264,347,565 bytes (252.1 MiB) |
| Installer SHA-256 | `5feed74e1d01ec52c11f760153b88d4ad02869ccfa0560c0da48412bd1e29d2e` |
| Blockmap | 277,222 bytes; SHA-256 `46a53722658e7e91d1c73ca132c6868952216180a2ae0473bf2aa20876a5b09d` |
| `latest.yml` | version `2.1.4`; installer size matches; SHA-512 matches the file |
| `latest.yml` SHA-512 | `fQaBogB2AS9rLB0m+MBkSK6kTv7KVmpvkLyhQUeUM3wG18DpAkG29gR5XSBb73fmxuhEL36R68vZD8ig+zjVPA==` |
| Unpacked application | 860 MiB (`du`), four Electron processes at startup |
| `app.asar` | 238 MiB |
| Bundled CLI | 252 MiB |
| Sandbox launcher | 39,424 bytes; SHA-256 `22f77caf768dcacb66ec7f06f4a6a809fe54051d486b64770fa830f5521d743b` |
| Sandbox manifest | `{version: 2.1.4, protocolVersion: 2, sha256: 22f77c…}`; matches the launcher |
| Installer ProductName | `OpenBots Editor` |
| Installer ProductVersion / FileVersion | `2.1.4` / `2.1.4` |
| Application ProductName / ProductVersion / FileVersion | `OpenBots Editor` / `2.1.4.0` / `2.1.4` |
| CompanyName | `openbots` |

The unpacked scan found no `.env`, `.pem`, `.p12`, `.key`, `.pfx` or `*secret*` files and no occurrence of
`D:\app\proj\openbots-dev` in `app.asar`. `resources/third-party/ripgrep` contains the bundled ripgrep licence
files.

## Signature evidence

`Get-AuthenticodeSignature` returned **NotSigned** for all four executable components:

| File | Status |
| --- | --- |
| `OpenBots-2.1.4-win-x64.exe` | NotSigned |
| `win-unpacked\OpenBots Editor.exe` | NotSigned |
| `win-unpacked\resources\openbots-cli.exe` | NotSigned |
| `win-unpacked\openbots-sandbox.exe` | NotSigned |

The host's Smart App Control policy is **on** (`VerifiedAndReputablePolicyState = 0x1`). The unsigned sandbox
launcher is therefore a real distribution and extension-execution risk. No security control was disabled to make a
test pass, and sandbox execution was not claimed.

## Packaged application evidence

The packaged launch test asserted:

- `app.isPackaged === true`; `app.getAppPath()` ends in `app.asar`;
- the renderer URL is `oc://renderer/`, never HTTP;
- the product shell (`[data-slot="sidebar-rail"]`) becomes visible;
- the main log contains `v2 CLI background service ready` and a `http://127.0.0.1:` endpoint;
- startup working set is **0.55 GB across 4 processes** with no browser tabs;
- the packaged archive contains the embedded browser pane, browser host strings and `browser_tabs_open`.

The hardened-preferences test asserted `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, and
`webviewTag !== true` on the actual packaged window.

## Installer evidence

The opt-in installer test passed in 2.5 minutes. Its phases were:

1. Installed silently to `%LOCALAPPDATA%\Programs\@openbotsdesktop\OpenBots Editor.exe` (35 s).
2. Stopped the installer-launched instance and its backend (41 s).
3. First installed launch reached its interface with its own backend (54.7 s).
4. After close, one backend remained; the test stopped it explicitly (85.6 s).
5. Reinstall over the installed copy finished (101.2 s).
6. Upgraded launch reached its interface (113.7 s).
7. After upgraded close, one backend remained; stopped explicitly (144.6 s).
8. Silent uninstall completed with no installation directory or process left (150.6 s).

The test's `finally` block uninstalls even after a failure. This is a controlled host run, not a clean Windows VM:
no project, provider, conversation, extension, scheduled task, browser automation, screenshot, notification or
first-run onboarding flow was exercised.

## Not tested / blocked

- Clean Windows VM installation and first-run onboarding.
- Project creation, provider connection, model discovery, agent task, browser automation, screenshots, document
  generation, scheduling and notifications on an installed build.
- Previous-version → new-version upgrade with real projects, credentials, knowledge, extensions, tasks and
  artifacts. The installer test reinstalled the same `2.1.4` artifact; it is not a version upgrade.
- macOS build, signature, notarization, Gatekeeper launch and Intel/Apple Silicon verification.
- Windows Authenticode signing, timestamping, publisher identity and SmartScreen/SAC behavior for a signed build.
- Automatic update check/download/install/restart, tampered metadata, corrupted package, signature rejection,
  downgrade rejection, disk exhaustion and interruption recovery.
- Full extension permission execution and sandbox enforcement under SAC.
- SBOM generation, dependency vulnerability scan and legal review of notices.

## Observations for the release owner

- The installed directory name is `@openbotsdesktop`, not `OpenBots`; the executable is `OpenBots Editor.exe`.
  Product naming and the target `ai.openbots.desktop` identity remain inconsistent with the WP-13 table.
- User data is under Electron `appData` (`%APPDATA%\...`), not `%LOCALAPPDATA%\openbots`.
- Closing the application leaves its shared backend running by design; the test stops it explicitly. This must be
  reconciled with update installation and background-service expectations before automatic install is enabled.
- The artifact is unsigned. Do not present it as a production download.
