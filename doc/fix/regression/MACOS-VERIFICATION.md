# WP-R11 macOS Verification

**Status: BLOCKED — no macOS host was available.**

The only host used in this pass is Windows 11 10.0.26300 (`uname`/win32), and the candidate was built and
tested there. macOS compatibility is **not inferred** from Windows evidence.

## What was confirmed from source only (not runtime)

| Item | Source | Confidence |
| --- | --- | --- |
| Path resolution honors darwin semantics | `packages/core/src/cli.ts` now selects `path.posix` for `platform === "darwin"`, including Homebrew roots and HOME install roots | source + Windows-host emulation test (**not** a macOS run) |
| macOS sandbox driver seam | `packages/core/src/filesystem/macos-vm.ts`; `FilesystemIsolation.probe()` reports `macos-vm` only after verification and otherwise `none` with a reason | source review |
| App packaging | `electron-builder.config.ts` `mac` target (dmg/zip), hardened runtime, entitlements, CLI entitlements exception, notarize | configuration review |
| Start script | `start-openbots-macos.command` at repository root | source presence |

## BLOCKED items

- Electron startup, window controls and font sizing on macOS.
- Provider availability and model selection.
- Browser behavior and managed popups.
- Workspace permissions under the macOS VM driver.
- Process execution, task cancellation and native security behavior.

None of these may be reported as verified until a macOS host runs the candidate and its suites.
