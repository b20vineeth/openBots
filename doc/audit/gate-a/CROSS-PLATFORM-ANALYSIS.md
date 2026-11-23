# Cross-platform analysis

The distinction the brief demands: **source-code compatibility** (what the code does per platform) versus
**platform verification** (what was actually executed). Everything in §3 is source-level reading. Only
Windows was exercised on this host, and only by the suites named in the Gate A report.

## 1. Platform branches in the source

`process.platform` appears in 223 files. Explicit comparisons: 38 `=== "darwin"`, 9 `=== "linux"`, plus
`win32` checks concentrated in the desktop and E2E support code. Representative files:

| File | Branch |
| --- | --- |
| `desktop/src/main/extension/host.ts` | extension bundle loading differs per platform |
| `desktop/src/main/files/discovery.ts`, `files/index.ts` | path discovery and case sensitivity |
| `desktop/src/main/lifecycle/index.ts` | install/upgrade lifecycle |
| `desktop/src/main/native/menu.ts` | application menu and shortcuts |
| `desktop/src/main/service/desktop-cli.ts` | spawning the bundled CLI |
| `desktop/src/main/windows/appearance.ts` | window chrome |
| `desktop/e2e/support/electron-access.ts` | Windows-only ACL grant for the Electron dist |
| `desktop/e2e/support/backend.ts` | `win32` process probing in E2E teardown |

## 2. Area-by-area compatibility

| Area | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Filesystem paths | `win32` joins, drive letters, case-insensitive | POSIX, case-sensitive by default | POSIX, case-sensitive |
| `archivePath()` traversal guard | rejects `\`, `:` and absolute paths — already platform-neutral (`manifest.ts`) | same | same |
| Process management | `tasklist`-style probing in E2E, CLI spawn | `processExists` via different probe | same as macOS branch |
| Security sandbox | Windows ACL grant (`electron-access.ts`) plus `sandbox_policy` | uses Electron sandbox; no ACL step | uses Electron sandbox |
| Credential storage | SQLite `credential` table with app-level encryption (`core/src/credential.ts`) — no OS keychain call was found | `NOT VERIFIED` whether a keychain is used | same as macOS |
| Notifications | `desktop/src/renderer/platform/notifications.ts` | same module, native API differences untested | untested |
| Extension packaging | NSIS installer (`package:win`), signed/un­signed handling | not exercised in this tree | no packaging target found in `package.json` scripts that was executed here |
| Native dependencies | bundled CLI per platform (`@openbots/cli-*` packages), Electron rebuild | `openbots-cli-darwin-*` not present in this tree | same |
| Runtime availability | Bun-based CLI present | `NOT VERIFIED` | `NOT VERIFIED` |

## 3. What the extension programme changes per platform

| Concern | Effect |
| --- | --- |
| Extension storage | SQLite only — portable, no per-platform path logic needed if the extension never writes files itself |
| Declarative screens | SolidJS renderer — portable |
| Action engine | Effect-based — portable |
| Signature verification | needs a crypto library available on all three (Node `crypto` is) — `NOT VERIFIED` for packaged Electron builds |
| Package install location | must follow the per-platform app-data convention already used by the extension manager |
| Notifications from extensions | routed through the existing renderer bridge, inheriting platform gaps |

## 4. Verification status

| Platform | Source audit | Tests executed |
| --- | --- | --- |
| Windows 11 (this host) | yes | yes — see Gate A report §verification |
| macOS | source reading only | **none** — no host; nothing claimed |
| Linux | source reading only | **none** |

## 5. Obligations before Gate B declares a platform supported

1. Run `bun run verify:local --all` and the desktop Playwright suites on macOS hardware.
2. Verify the installer/updater path for extension packages on macOS (notarisation interacts with signed
   extension installs).
3. Confirm credential encryption uses the OS keychain where available, or document why it does not.
4. Confirm notification behaviour and app-data paths on all three platforms.
5. Confirm the CLI artifact for each platform ships, since the extension host depends on the backend.
