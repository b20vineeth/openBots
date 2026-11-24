# WP-13 release readiness

Baseline: `origin/main@9c1add58f7d4e9a2fa9838df1b34208df380ae2e`. Evidence date: 2026-11-24.
Release version built: `2.1.4`. Host: Windows 11 x64 build `10.0.26300.9974`, Bun 1.4.4.

# Final status: BLOCKED

Windows x64 packaging is reproducible and the unsigned installer was installed, launched, reinstalled and
uninstalled on this controlled host. Public distribution is not approved. WP-R11 is **NOT READY**, no production
signature exists, and macOS has not been built or notarized.

This report separates **packaging readiness** (a Windows artifact exists and was exercised) from **distribution
readiness** (signed, independently verified, approved for public download). Only the former is partially achieved.

## 1. WP-R11 gate

The actual WP-R11 report remains **NOT READY**:

- `D-R11-05` quote draft isolation is a confirmed P0.
- Extension grant/deny/revoke execution (`EXT-08`) and the installed extension renderer (`EXT-15`) are blocked.
- Sandbox enforcement on a clean packaged host is unverified.
- Production scenarios D–L were not completed; macOS verification is absent.

No P0 was waived. No security control was disabled. The release target is **BLOCKED** by Gate A.

## 2. Existing release infrastructure reused

| Area | Existing implementation reused |
| --- | --- |
| Desktop build | `packages/desktop`, `electron-vite` 6 |
| Installer | `electron-builder` 26.15.7, NSIS, per-user, one-click |
| Update client | `electron-updater` 6.8.9 behind `packages/gui-extensions/src/updater` |
| CLI/runtime | Bun-compiled `packages/cli`, staged as `openbots-cli.exe` with a version sidecar |
| Sandbox | `packages/core/native/windows-sandbox`, shipped with a SHA-256 manifest |
| Channels | Existing per-channel app IDs, product names, feeds and profile directories |
| Version provider | `packages/script/src/index.ts`, extended rather than duplicated |
| Upstream release workflow | `.github/workflows/publish.yml` left intact, repository-gated and not armed |

No second updater, installer framework or packaging tree was added.

## 3. Packaging architecture

`electron-builder` produces:

- `OpenBots-<version>-win-x64.exe` — NSIS installer;
- `win-unpacked\OpenBots Editor.exe` — packaged Electron application;
- `resources\openbots-cli.exe` and `openbots-cli.version` — bundled runtime;
- `openbots-sandbox.exe` and `openbots-sandbox.exe.manifest.json` — beside the application executable;
- `latest.yml` and blockmap for the update client.

`packages/script/src/version.ts` is the tested version/channel resolver:

- stable uses the repository version or an explicit `openbots_VERSION`;
- `prod` normalizes to the `latest` update channel;
- preview builds use `0.0.0-<channel>-<run>`;
- `major`, `minor` and `patch` bumps are supported;
- no `OPENCODE_*` variables or npm `@opencode/cli` lookup remain.

## 4. Windows package results

| Item | Result |
| --- | --- |
| CLI build | Exit 0; `openbots v2.1.4`; sidecar `2.1.4` |
| Desktop build | Exit 0 |
| NSIS package | Exit 0 |
| Installer | 264,347,565 bytes (252.1 MiB) |
| Installer SHA-256 | `5feed74e1d01ec52c11f760153b88d4ad02869ccfa0560c0da48412bd1e29d2e` |
| Blockmap | 277,222 bytes; SHA-256 `46a53722658e7e91d1c73ca132c6868952216180a2ae0473bf2aa20876a5b09d` |
| `latest.yml` | version 2.1.4, correct size and matching SHA-512 |
| Unpacked application | 860 MiB; `app.asar` 238 MiB; CLI 252 MiB |
| Sandbox launcher | 39,424 bytes; hash matches its manifest |
| Product name | **OpenBots Editor** (not the target “OpenBots”) |
| Version metadata | Installer 2.1.4; application 2.1.4.0 / 2.1.4; sidecar 2.1.4 |
| Signatures | Installer, app, CLI and sandbox all **NotSigned** |

## 5. Windows runtime and installer verification

Real tests executed:

- Packaged app: `app.isPackaged` true, `app.asar` path, `oc://renderer/`, product shell visible, bundled backend
  ready on loopback, 0.55 GB working set across four processes. **1 passed, 27.9 s.**
- Hardened preferences: `sandbox=true`, `contextIsolation=true`, `nodeIntegration=false`, `webviewTag` not true.
  **1 passed, 22.0 s.**
- Installer: silent per-user install, first launch with its own backend, reinstall, upgraded launch, silent
  uninstall with no installation left. **1 passed, 2.5 min.**

Not exercised: clean Windows VM, onboarding, project creation, provider/model setup, agent execution, browser
automation, screenshots, notifications, scheduling, real previous→new upgrade, or data migration on an installed
build. The installer test reinstalled the same `2.1.4` artifact.

## 6. Signing and notarization

Windows: **BLOCKED**. No Azure Artifact Signing account, certificate profile or credentials are available. The
existing `script/sign-windows.ps1` hook is intact and skips without them. The host has Smart App Control **on**
(`0x1`); the unsigned sandbox launcher is a concrete risk for extension execution. SmartScreen reputation is not
implied even after signing.

macOS: **BLOCKED**. No macOS host, Apple Developer account, Developer ID Application certificate or notarization
credentials. No `.app`, DMG, ZIP, signature or ticket was produced. Hardened-runtime and entitlement configuration
exists but is unverified.

| Credential | Purpose | Status |
| --- | --- | --- |
| Windows signing certificate/service | Authenticode for installer, app, CLI, sandbox | **MISSING** |
| Apple Developer account | macOS distribution | **MISSING** |
| Developer ID Application certificate | macOS signing | **MISSING** |
| Apple notarization credentials | Notary submission/stapling | **MISSING** |
| GitHub release authorization | Draft/publication | **NOT CONFIGURED for this repo** |
| Protected CI approval | Release environment | **NOT VERIFIED** |

## 7. Updates, channels and data

The existing `electron-updater` architecture remains. The runtime feeds remain:

- beta: `https://openbots.ai/update/api/beta/desktop/openbots/`
- prod: `https://openbots.ai/update/api/latest/desktop/openbots/`

The new GitHub workflow creates only a draft Release; it does **not** switch the live feed. End-to-end
check → download → hash/signature verification → install → restart was not run because there is no signed second
version or published feed.

Channel isolation is configuration-tested: distinct app IDs, profiles and feeds; updater disabled in `dev`; no
in-app channel switch. Cross-channel install was not run.

Current identity remains `ai.openbot.desktop.dev`, `ai.openbot.desktop.beta`, `com.openbots.editor`, protocol
`openbots://`, product “OpenBots Editor”. The WP-13 target `ai.openbots.desktop` / `bots://` / “OpenBots” was not
applied: it would reverse an existing profile migration and requires an approved, tested data migration. See
`DATA-MIGRATION.md`.

## 8. CI/CD and GitHub Releases

`.github/workflows/release-desktop.yml` is new and dispatch-only:

- `contents: read` at workflow scope;
- Windows x64 build on `windows-2025`;
- release preflight, CLI build, desktop prepare/build, NSIS package;
- runtime-content and checksum checks;
- production Authenticode gate;
- draft release only, behind the protected `release` environment;
- pinned action SHAs.

It is YAML-valid but **has not run**. GitHub Actions on this account previously failed at job start because of a
billing/spending-limit problem. The upstream `publish.yml` remains gated to `anomalyco/openbots` and was not armed.
No GitHub Release, tag or public asset exists.

## 9. Licensing, privacy and security

- `THIRD-PARTY-NOTICES.md` is an engineering inventory only. No SBOM, vulnerability scan or legal review was
  produced.
- The packaged tree contains ripgrep licences; the app contains no `.env`, key, certificate or secret file and no
  development path string in `app.asar`.
- No shared production AI key is bundled. Provider configuration remains user-supplied through OB-ENV.
- Optional Sentry reporting is enabled only when a DSN is supplied; breadcrumbs are disabled. A full
  data-minimization audit is still required.
- Existing Electron controls passed the packaged preference test, but WP-R11 quote isolation, extension
  authorization and sandbox enforcement remain open.

## 10. Readiness gates

| Gate | Status | Evidence |
| --- | --- | --- |
| A — Engineering | **FAIL** | WP-R11 NOT READY; quote P0, extension and sandbox gaps |
| B — Packaging | **PARTIAL** | Windows x64 installer builds and installs; macOS absent |
| C — Signing | **FAIL** | All Windows components NotSigned; no Apple certificate |
| D — Installation | **PARTIAL** | Controlled per-user install/launch/uninstall passed; no clean VM or full first run |
| E — Upgrade | **NOT TESTED** | Same-version reinstall only; no previous→new data-preservation test |
| F — Distribution | **FAIL** | No signed artifacts, SBOM, legal review or verified public docs |
| G — Publication approval | **NOT REQUESTED** | No release published |

## 11. Final status matrix

| Feature | Priority | Status | Verification evidence |
| --- | --- | --- | --- |
| WP-R11 Acceptance | P0 | **BLOCKED** | Quote `D-R11-05`, EXT-08/EXT-15, sandbox and scenarios D–L unresolved |
| OpenBots Branding | P0 | **PARTIAL** | Icon/branding in package; product is “OpenBots Editor”, target “OpenBots” not applied |
| Version Management | P0 | **PARTIAL** | Resolver tests 9/9; 2.1.4 consistent across app, CLI, sidecar and metadata; no release tag or prerelease build |
| Runtime Bundling | P0 | **PARTIAL** | CLI/app.asar/sandbox/node-pty packaged and verified; no full installed task run |
| Windows x64 Installer | P0 | **PARTIAL** | NSIS built; controlled install/launch/reinstall/uninstall passed; unsigned |
| Windows ARM64 Installer | Scope dependent | **NOT TESTED** | Not built |
| Windows Code Signing | P0 | **BLOCKED** | No signing credentials; all components NotSigned |
| Windows Sandbox Packaging | P0 | **PARTIAL** | Launcher + valid hash manifest shipped; SAC is on and execution unverified |
| macOS ARM64 Package | P0 | **BLOCKED** | No macOS host |
| macOS Intel Package | Scope dependent | **BLOCKED** | No macOS host |
| macOS Code Signing | P0 | **BLOCKED** | No Developer ID certificate |
| macOS Notarization | P0 | **BLOCKED** | No Apple credentials |
| Application Data Paths | P0 | **PARTIAL** | Uses Electron `%APPDATA%\<id>`, not target `%LOCALAPPDATA%\openbots`; installer test used temp profile |
| Release Channel Isolation | P0 | **PARTIAL** | Distinct IDs/feeds/profiles and config tests; no cross-channel install test |
| Data Migration | P0 | **PARTIAL** | Existing transactional profile/SQLite migrations tested; identity migration blocked |
| Upgrade Preservation | P0 | **PARTIAL** | Reinstall preserved temp profile entry count; no previous→new version or real user data |
| Safe Uninstallation | P0 | **PARTIAL** | Silent uninstall removed install/processes; profile preserved; no UI data-delete option verified |
| Automatic Updates | P0 | **PARTIAL** | Existing updater retained; no end-to-end signed update |
| Update Integrity | P0 | **PARTIAL** | HTTPS/hash/publisher policy configured; no tampered/signed artifact test |
| Update Recovery | P0 | **NOT TESTED** | No interrupted/corrupt/downgrade campaign |
| Background Service | P0 | **PARTIAL** | Installed app starts/stops its backend; one remained after close until explicit stop |
| GitHub Actions | P0 | **PARTIAL** | Dispatch-only workflow valid; not executed (account billing failure) |
| CI/CD Security | P0 | **PARTIAL** | Least privilege, dispatch-only, protected draft job; environment/secrets not verified |
| GitHub Releases | P0 | **PARTIAL** | Draft-only job defined; no release, tag or asset created |
| Release Notes | P0 | **PARTIAL** | CHANGELOG/template prepared; no generated release notes |
| Dependency Licensing | P0 | **PARTIAL** | Direct-component inventory only; no SBOM, scan or legal review |
| Privacy Controls | P0 | **PARTIAL** | Optional Sentry/breadcrumbs disabled by config; no public audit |
| Provider Configuration | P0 | **PARTIAL** | Existing user-supplied providers retained; not exercised on installed build |
| First-Run Experience | P0 | **NOT TESTED** | Packaged onboarding was seeded for shell tests |
| Production Security | P0 | **PARTIAL** | Packaged sandbox/contextIsolation/nodeIntegration checks passed; WP-R11 gaps remain |
| Installer Optimization | P0 | **PARTIAL** | 252 MiB installer / 860 MiB unpacked measured; no dedupe or optional-component reduction |
| Clean Windows Installation | P0 | **PARTIAL** | Controlled host install passed; not a clean VM, no full checklist |
| Clean macOS Installation | P0 | **BLOCKED** | No macOS host or artifacts |
| Upgrade Verification | P0 | **NOT TESTED** | Only same-version reinstall |
| Installed Application E2E | P0 | **PARTIAL** | Installed app reached shell and backend; no project/provider/task/browser run |
| Linux Distribution | P1 | **DEFERRED** | Existing config only; out of scope |
| Enterprise Distribution | P1 | **DEFERRED** | Out of scope |
| Public Documentation | P0 | **PARTIAL** | Draft docs exist; no legal review and no approved download |
| Publication Approval | P0 | **BLOCKED** | Not requested; Gate G closed |

## 12. Remaining P0 blockers

1. WP-R11: quote draft isolation, extension grant execution/installed renderer, sandbox enforcement, scenarios D–L.
2. Windows Authenticode signing and publisher verification; Smart App Control currently on.
3. macOS build host, Developer ID signing and notarization.
4. Clean Windows and macOS installation/onboarding evidence.
5. A real previous-version → new-version upgrade preserving projects, conversations, credentials, knowledge,
   extensions, scheduler entries and artifacts.
6. Signed end-to-end automatic update, including tamper/signature/downgrade failure paths.
7. Identity/protocol migration decision and implementation (`ai.openbots.desktop`, `bots://`, “OpenBots”).
8. SBOM, dependency vulnerability scan and legal review of notices.
9. CI execution and a protected release environment; GitHub Actions billing must be resolved.
10. Explicit publication approval after Gates A–F pass.

## 13. Changed source and documentation

Source/configuration:

- `package.json` — `verify:release`
- `packages/desktop/electron-builder.config.ts` — versioned artifact name
- `packages/desktop/e2e/browser/installer.spec.ts` — resolves the versioned installer and packaged product
- `packages/script/src/index.ts` — OpenBots release inputs and resolver wiring
- `packages/script/src/version.ts` — new tested version/channel/release resolver
- `packages/script/test/version.test.ts` — 9 tests
- `script/publish.ts` — OpenBots release-notes variable
- `script/verify-release.ts` — new preflight
- `.github/workflows/release-desktop.yml` — new dispatch-only draft pipeline

Documentation:

- `CHANGELOG.md`
- `docs/release/PUBLIC-DISTRIBUTION.md`
- `doc/release/WP-13/RELEASE-ENGINEERING.md`
- `doc/release/WP-13/BUILD-INSTRUCTIONS.md`
- `doc/release/WP-13/WINDOWS-INSTALLATION.md`
- `doc/release/WP-13/MACOS-INSTALLATION.md`
- `doc/release/WP-13/CODE-SIGNING.md`
- `doc/release/WP-13/MACOS-NOTARIZATION.md`
- `doc/release/WP-13/AUTO-UPDATE.md`
- `doc/release/WP-13/RELEASE-CHANNELS.md`
- `doc/release/WP-13/DATA-MIGRATION.md`
- `doc/release/WP-13/RELEASE-SECURITY.md`
- `doc/release/WP-13/THIRD-PARTY-NOTICES.md`
- `doc/release/WP-13/RELEASE-TEST-REPORT.md`
- `doc/release/WP-13/RELEASE-READINESS.md` (this file)

Installer binaries, `win-unpacked`, blockmaps and `latest.yml` remain generated artifacts under
`packages/desktop/dist/`; they are not committed.

## 14. Delivery

Branch: `feature/OB-13-release-engineering`, based on `origin/main@9c1add58`.

Commit SHA and pull request URL: recorded in the delivery message and final commit metadata. No force-push, merge to
`main`, tag or public release was performed.

## 15. Final summary

| Metric | Result |
| --- | --- |
| WP-R11 status | **NOT READY** |
| Windows package | **BUILT** — 252.1 MiB NSIS, 860 MiB unpacked |
| Windows signature | **BLOCKED** — NotSigned |
| Windows clean installation | **PARTIAL** — controlled host, not clean VM |
| macOS package | **BLOCKED** |
| macOS signature | **BLOCKED** |
| macOS notarization | **BLOCKED** |
| macOS clean installation | **BLOCKED** |
| Automatic update verification | **PARTIAL / not end-to-end** |
| Data migration verification | **PARTIAL** |
| Security acceptance | **BLOCKED** |
| Automated tests passed | 22 focused unit tests + 1 controlled installer E2E + 2 packaged E2E; root check 34/34 |
| Automated tests failed | 0 in the executed set |
| Windows release readiness | **BLOCKED** |
| macOS release readiness | **BLOCKED** |
| Remaining P0 blockers | WP-R11, signing, macOS, clean install, upgrade, update E2E, identity, SBOM/legal |
| WP-13 status | **BLOCKED** |
| Public release approval | **NOT REQUESTED** |
