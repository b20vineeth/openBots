# WP-13 — Production Packaging and Public Release Readiness

**Decision: WP-13 BLOCKED. No production artifact was built, signed, notarized, published or uploaded.**

Two independent blockers, both verified against `origin/main` in this session:

1. Its prerequisite — WP-R11 acceptance — has not passed (`doc/fix/regression/R11-REPORT.md`, `77829b23`), and
   WP-R11 itself is gated behind WP-R07/WP-R08/WP-R10, which still fail on `main`.
2. Release infrastructure is inert in this repository: every release/deploy workflow is guarded by
   `if: github.repository == 'anomalyco/openbots'`.

This document records the packaging audit that the brief requires, so the blocked state is precise and the path
out is explicit rather than guessed.

## 1. Repository and commit

| Item | Value |
| --- | --- |
| Repository | `openbots-dev` (`b20vineeth/openBots`) |
| `origin/main` HEAD | `03ace4c6` |
| Worktree | `.w/r13` |
| Branch | `docs/OB-r13-release` |
| Host | Windows 11 x64, Bun 1.4.4 |
| macOS host | **unavailable** |

## 2. WP-R11 prerequisite

| Requirement | Status | Evidence |
| --- | --- | --- |
| WP-R11 acceptance | **FAILED** | R11 report: gates A–C fail on `main`; core 176 fails, server 19 fails; no Electron matrix executed |
| Release matrix (REL-01…REL-30) | **NOT TESTED** | not runnable while WP-R11 is blocked |

## 3. Packaging architecture (audited)

`packages/desktop/electron-builder.config.ts` (374 lines) is the single, existing packaging system. Nothing was
duplicated.

| Concern | Implementation | Status |
| --- | --- | --- |
| Build tool | electron-builder, `afterSign: provisionSandboxManifest` (line 203) | CONFIGURED |
| Windows target | `nsis`, one-click, per-user, custom `installer.nsh` (lines 281–300) | CONFIGURED, not built |
| macOS target | `dmg` + `zip`, `hardenedRuntime: true`, `entitlements.plist`, `notarize: true` (lines 260–276) | CONFIGURED, not built |
| Linux target | AppImage, deb, rpm (line 319) | CONFIGURED, out of scope |
| Artifact naming | `openbots-desktop-${os}-${arch}.${ext}` (line 146) | CONFIGURED |
| Channel identity | `dev` = `ai.openbot.desktop.dev`, `beta` = `ai.openbot.desktop.beta`, `prod` = `com.openbots.editor` (config + `electron-builder.config.test.ts`) | VERIFIED by unit test |
| Sandbox launcher | Built **inside packaging**: `execFileAsync("bun", ["run","--cwd","packages/core","build:sandbox-launcher"])` (line 68), copied via `win.extraFiles` with its manifest (lines 284–290) | CONFIGURED — corrects R11/D1 |
| Runtime CLI | Bundled per-platform CLI binaries; dev-only prebuilds excluded (lines 166–175) | CONFIGURED |
| Icons | `icons/{dev,beta,prod}` + `openbots-icon-master.png` | PRESENT |
| Branding | Splash tagline "Think Beyond. Automate Everything." (`src/main/windows/splash.ts:255`, `i18n/en.ts:99`), product names "OpenBots Editor" (prod), "OpenBots Editor Beta", "OpenBots Editor Dev" | VERIFIED in source/tests |
| Update client | `packages/gui-extensions/src/updater/*` on `electron-updater` 6.8.9, enabled only when `build.packaged && channel !== "dev"` | CONFIGURED |
| Update manifest service | `services/update` (`src/index.ts`), deployed by `.github/workflows/deploy-update.yml` | **BLOCKED — see §11** |
| Update signature check | `win.verifyUpdateCodeSignature: channel !== "dev"` (line 293) | CONFIGURED |

**Correction to the R11 defect list:** D1 ("install never builds the launcher") is a development/test-environment
gap only. Packaging does build it. It still requires Bun on the packaging machine, which must be documented as a
build-, not run-, time dependency.

## 4. Windows build results — NOT TESTED

No installer was produced. Not run: `bun run build:desktop`/electron-builder, NSIS install/uninstall, Start Menu
and shortcut behaviour, upgrade-in-place, x64/ARM64 artifacts, SmartScreen.

## 5. macOS build results — BLOCKED

No macOS host. Cross-compilation is not attempted and no macOS claim is made. The configuration
(`hardenedRuntime`, entitlements, `notarize: true`, dmg+zip) is present but unexercised.

## 6. Signing verification — BLOCKED

- Windows: `win.signtoolOptions.sign: signWindows` exists as a hook; no certificate or managed-signing secret is
  available in this environment, and none was searched for or fabricated.
- macOS: `sign(macSignOptions(options))` with entitlements; `entitlements.cli.plist` also present. No Developer ID
  identity is available.
- Repository contains no private key material (searched by name only, nothing read or printed). No unsigned
  artifact was produced or presented as a release.

## 7. Notarization verification — BLOCKED

`notarize: true` is configured for macOS. Apple credentials are absent, so no submission, status check, stapling
or Gatekeeper assessment was performed. REL-07/REL-08: **NOT TESTED**.

## 8. Auto-update verification — BLOCKED by release infrastructure identity

The client half exists and is well factored (packaged-only, channel-aware, signature-verified on Windows). The
server half cannot deploy from this repository:

```
.github/workflows/deploy-update.yml:18   if: github.repository == 'anomalyco/openbots' && github.ref_name == 'production'
```

The same guard exists in `deploy.yml`, `deploy-files.yml`, `deploy-www.yml`, `deploy-changelog.yml`,
`deploy-posts.yml`, `models-snapshot.yml` and `publish.yml` (lines 44, 80, 143). In `b20vineeth/openBots` every
one of those jobs is skipped, and `publish.yml` additionally triggers on `ci`/`dev`/`beta`/`snapshot-*` branches,
not `main`. So there is **no release channel, no update manifest and no published artifact** from this repository —
update discovery (REL-17), installation (REL-18), signature rejection (REL-19), interrupted update (REL-20) and
channel isolation (REL-28) are all **NOT TESTED**.

## 9. Migration verification — NOT TESTED

Upgrade-with-data paths (projects, conversation history, OB-ENV credentials, scheduler, extensions, SQLite
migrations) were not exercised because no installable older/newer pair of builds exists in this repository. No
migration was modified, and no assumption is made that migrations are reversible.

## 10. Clean-machine testing — NOT TESTED

No packaged artifact, therefore no clean-machine run. REL-01, REL-05, REL-26, REL-30: NOT TESTED.

## 11. Security results

| Check | Status |
| --- | --- |
| Signed executable identity | BLOCKED (no certificate) |
| Installer integrity / checksums | NOT TESTED (no artifact) |
| Update signature rejection | CONFIGURED (`verifyUpdateCodeSignature`), NOT TESTED |
| Sandbox enforcement in a packaged app | CONFIGURED (launcher + manifest provisioned at packaging); packaged run NOT TESTED |
| Credential storage in packaged app | NOT TESTED |
| Logging redaction | NOT TESTED |
| Local service exposure in packaged app | NOT TESTED |

No security control was weakened. No artifact was published.

## 12. Runtime dependency verification

- Electron runtime, core/server/agent bundles and CLI binaries are packaged by the existing config.
- The security sandbox executable is produced during packaging and shipped beside the app with its manifest.
- Bun is a **build-time** requirement (launcher build, CLI bundling) and is not required by end users — this is
  consistent with the brief, but it must be stated in release documentation and in CI image choice.
- Verified only by configuration inspection, not by running a packaged build.

## 13. Installer and application screenshots

None. No installer and no packaged app exist in this pass, so no screenshots are shown or claimed.

## 14. Performance measurements

None. No installer size, installed size, startup, memory, update size or shutdown numbers exist without a packaged
build, and none are invented here.

## 15. Release artifact names and checksums

None produced. The configured names would be `openbots-desktop-windows-<arch>.<ext>` and
`openbots-desktop-macos-<arch>.<ext>`; no checksum was computed.

## 16. CI/CD workflow results

No workflow was dispatched. All publish/deploy jobs are repository-gated to `anomalyco/openbots` (§8) and would be
skipped here regardless. This is a configuration decision for the owner: either the release workflows move to the
repository that owns the release identity, or the guards and all repository-specific secrets are re-pointed — the
latter requires credentials this environment does not have.

## 17. Release identity items requiring an owner decision

1. **Product name.** The brief requires "OpenBots"; the prod `productName` is "OpenBots Editor". Changing it
   changes the installed-app identity, user-data directory expectations and update identity, so it must be decided
   deliberately, not silently.
2. **Release repository.** `anomalyco/openbots` vs `b20vineeth/openBots` (§8).
3. **Channel promotion map.** `publish.yml` builds from `ci`/`dev`/`beta`/`snapshot-*`; how a `main` merge becomes a
   stable release is undocumented.

## 18. Remaining defects

| ID | Severity | Description | Status |
| --- | --- | --- | --- |
| R13-1 | P0 | WP-R11 not accepted, so the release gate cannot open | OPEN |
| R13-2 | P0 | Release/update workflows gated to `anomalyco/openbots`; no release or update channel exists here | OPEN |
| R13-3 | P0 | No Windows or Apple signing credentials; no notarization possible | OPEN (BLOCKED) |
| R13-4 | P0 | No macOS host for real execution | OPEN (BLOCKED) |
| R13-5 | P1 | App name "OpenBots Editor" vs required "OpenBots" | OPEN (decision) |
| R13-6 | P1 | Bun assumed present on packaging machines; undocumented in release docs | OPEN |
| R11-D1 | — | Reclassified: launcher is built at packaging; only the dev/test environment lacked it | CORRECTED |

## 19. Release readiness decision

**BLOCKED / NOT READY.** This is not a documentation-only outcome: the two hard blockers (failed prerequisite gate,
inert release infrastructure in this repository) are facts about the repository, verified above. No artifact exists
to release, and none was published or uploaded.

Unblock order: WP-R11 gates → release-repository identity and secrets → signing certificate(s) and Apple Developer ID
→ Windows package build and REL-01…04, 09…14, 22…27 → macOS host for REL-05…08 → update channel end-to-end
REL-17…20, 28…30.

## 20. Commit SHA and PR status

Branch `docs/OB-r13-release`; commit recorded on push. No pull request: there is no release candidate to review.
