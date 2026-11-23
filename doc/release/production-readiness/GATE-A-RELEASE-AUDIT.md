# WP-13 Gate A — release architecture audit

Branch `docs/OB-production-readiness` (the work package proposed `release/OB-production-readiness`; this repository's
`AGENTS.md` restricts branch types to `feature|fix|ui|docs|ci`, and Gate A is documentation, so the `docs/` type is used —
Gate B–D code should branch as `feature/`).
Base `origin/main@2c4d9a42`. Worktree `.worktrees/OB-release-readiness`. Host Windows 10.0.26300 x64, Node/Bun as used by
CI. Captured 2026-11-23.

**Gate A status: audit complete. No certificate purchased, no account created, no workflow changed, no code changed.**

## 1. What already exists

### 1.1 Packaging (`packages/desktop/electron-builder.config.ts`)

| Concern | Current implementation |
| --- | --- |
| Channels | `resolveChannel()` accepts `dev`, `beta`, `prod`, maps `latest → prod`, defaults `dev` |
| App IDs | dev `ai.openbot.desktop.dev`, beta `ai.openbot.desktop.beta`, prod `com.openbots.editor` |
| Product names | `OpenBots Editor Dev` / `OpenBots Editor Beta` / `OpenBots Editor` |
| Windows target | `nsis`, `oneClick: true`, `perMachine: false`, custom `installer.nsh`, icon per channel |
| macOS target | `dmg` + `zip`, `hardenedRuntime: true`, `gatekeeperAssess: false`, `notarize: true`, entitlements plist, CLI-specific entitlements for bun-pty |
| Linux target | `AppImage`, `deb`, `rpm`, `.desktop` sync, rpm build-id suppression |
| Update feed | `publish: { provider: "generic", url: "https://openbots.ai/update/api/{latest\|beta}/desktop/openbots/" }` for beta/prod; none for dev |
| Windows signing hook | `win.signtoolOptions.sign = signWindows` → `script/sign-windows.ps1` via `pwsh`, only when `process.platform === "win32"` **and** `GITHUB_ACTIONS === "true"` |
| Update signature check | **`win.verifyUpdateCodeSignature: false`** |
| Protocol | `protocols.schemes: ["openbots", "openbots"]` (duplicate literal, no `bots://`) |
| Sandbox | `openbots-sandbox.exe` + SHA-256 manifest provisioned after signing |

### 1.2 Windows signing in CI (`.github/workflows/publish.yml`)

Azure **Artifact Signing** (formerly Trusted Signing) is already wired: `azure/login@v2.3.0` →
`azure/artifact-signing-action@v1.2.0` with `secrets.AZURE_TRUSTED_SIGNING_{ENDPOINT,ACCOUNT_NAME,CERTIFICATE_PROFILE}`
(lines 283-305, 354-356, 407). `script/sign-windows.ps1` timestamps against `http://timestamp.acs.microsoft.com` (RFC 3161)
and the job excludes Azure CLI/PowerShell/Developer CLI credentials from the signed bundle (lines 316-318), i.e. the
signing provenance is already scoped.

### 1.3 macOS signing and notarization in CI

`apple-actions/import-codesign-certs@v2.0.0` with `secrets.APPLE_CERTIFICATE` / `APPLE_CERTIFICATE_PASSWORD`
(lines 147-151, 396-397), and notarization credentials are materialised from `secrets.APPLE_API_KEY_PATH` into
`$RUNNER_TEMP/apple-api-key.p8` (line 401) for electron-builder's `notarize: true`.

### 1.4 Updater (reuse, not replacement)

`electron-updater` is already the update engine, wrapped by the built-in GUI extension `packages/gui-extensions/src/updater/`:

| File | Role |
| --- | --- |
| `platform.ts` | `electron-updater`'s `autoUpdater.checkForUpdates()`, `update-downloaded`, arch-aware installer selection (Windows ARM64 emulation, macOS Rosetta) |
| `main.ts` | loads only in packaged builds that update, after the first window |
| `machine.ts` | update state machine, NSIS delta/blockmap handling |
| `section.tsx`, `whats-new.tsx`, `actions.tsx` | settings section, release notes, actions |
| `contract.ts`, `log.ts`, `i18n/` | typed contract, logging, strings |

`packages/cli/src/services/updater.ts` (+ `updater.test.ts`, `updater-install.test.ts`) updates the CLI separately.
`.github/workflows/deploy-update.yml` deploys the update **service**; the feed URL is the `openbots.ai/update/...` generic
provider, **not** GitHub Releases.

### 1.5 Versioning

Desktop and CLI both `2.1.4`; `publish.yml` sets `openbots_CHANNEL` to `dev` for the dev ref and `prod`/`beta` for the
desktop job (lines 448-489), and builds with `--publish never`, uploading artifacts (lines 529-534).

## 2. Missing functionality

| ID | Gap | Evidence |
| --- | --- | --- |
| RL-01 | **The release pipeline does not run in this repository.** Every signing/packaging job is gated `if: github.repository == 'anomalyco/openbots'` | `publish.yml:143,198,220,348` |
| RL-02 | No public download page or artifact host in this repository; feed is `openbots.ai/update/...` | `electron-builder.config.ts` publish block |
| RL-03 | Channel switching in-app is not exposed; channel is fixed at build time | no `openbots_CHANNEL` consumer in `app/` |
| RL-04 | No Windows ARM64 installer proof, no macOS Intel proof, no Linux package proof on this host | WP-R06 `PACKAGED-BROWSER-REPORT.md` |
| RL-05 | No notarization run: `notarize: true` has never executed here (needs Apple credentials) | `publish.yml:401` secrets absent locally |
| RL-06 | No release-channel metadata/manifest verification (`latest.yml` is produced by electron-builder at publish time only) | no checked-in update metadata |
| RL-07 | No licensing/privacy documents in the repository (license file per package is MIT metadata only) | no `PRIVACY.md`, no EULA |

## 3. Security gaps

| ID | Gap | Impact |
| --- | --- | --- |
| RS-01 | `win.verifyUpdateCodeSignature: false` | an update artifact is installed without verifying its Authenticode signature; electron-builder's own check is disabled |
| RS-02 | Protocol schemes are `openbots` listed twice, not the approved `bots://` | deep-link spoofing surface and branding mismatch |
| RS-03 | App IDs do not match the approved identifiers (`ai.openbot.desktop.*`, prod `com.openbots.editor` vs `ai.openbots.desktop`) | installer/uninstall keys, userData dirs, update feed identity all inherit the mismatch |
| RS-04 | Updates are pulled from a generic HTTPS feed with no published signing policy for the feed itself | needs hash + signature verification on the client side (RS-01) |
| RS-05 | Signing is skipped entirely outside `GITHUB_ACTIONS === "true"` (by design) — but with RL-01 the fork produces unsigned artifacts that look releasable | unsigned builds must stay clearly labelled (WP-R06 §1 did label them) |
| RS-06 | Extension package signing does not exist (WP-R08 Gate A: marketplace has no schema) | cannot verify extension integrity at install time |

## 4. External accounts and certificates required

| Requirement | Detail | Needed for |
| --- | --- | --- |
| Azure subscription + Artifact Signing account | Basic or Premium; identity validation 1-20 business days; individuals US/Canada, organizations US/CA/EU/UK | Windows Authenticode on desktop, CLI, sandbox, installer |
| Certificate profile | Trusted Signing certificate profile per account | same |
| Apple Developer Program | $99/year; Developer ID Application certificate; Team ID | macOS signing |
| Notarization credential | App Store Connect API key (`.p8`) + key ID + issuer ID, or Apple ID + app-specific password | notarization |
| GitHub Actions secrets | `AZURE_TRUSTED_SIGNING_*`, `AZURE_CLIENT_ID/TENANT_ID/SUBSCRIPTION_ID`, `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_API_KEY_PATH` | CI |

**Private keys must never enter the repository**; the existing design already keeps them in secrets and Signs via the
Azure hosted service (no local `.pfx`), which is the correct shape.

## 5. Estimated recurring cost (verified 2026-11-23)

| Item | Cost | Source |
| --- | --- | --- |
| Azure Artifact Signing Basic | **$9.99/month** (5,000 signatures, $0.005 extra) | Microsoft pricing / Azure product page |
| Azure Artifact Signing Premium | $99.99/month (100,000 signatures) | same |
| Apple Developer Program | **$99/year** | Apple developer program pages |
| GitHub macOS runners (`macos-26`) | billed per minute; the release matrix builds mac x64 + arm64 | GitHub Actions pricing (usage-dependent) |
| Blacksmith runners (`blacksmith-4vcpu-ubuntu-2404`) | third-party runner minutes | vendor pricing (usage-dependent) |

**Minimum additional recurring spend: ~$219/year** (Basic signing $119.88 + Apple $99). Premium signing raises it to
~$1,298/year. CI minutes and the update service are already in use and not new.

## 6. Channel analysis

| Channel | App ID today | Update feed | Verdict |
| --- | --- | --- | --- |
| dev | `ai.openbot.desktop.dev` | none | no auto-update, correct for development |
| beta | `ai.openbot.desktop.beta` | `…/beta/desktop/openbots/` | separate identity + feed, correct |
| prod | `com.openbots.editor` | `…/latest/desktop/openbots/` | separate feed, but identity is not the approved `ai.openbots.desktop` |

Downgrade protection is electron-builder's semver comparison in `electron-updater`; channel isolation comes from the
distinct app IDs and feeds. Cross-channel switching is not exposed in the UI, so no accidental cross-channel update is
possible today.

## 7. Infrastructure dependencies

1. `openbots.ai` update service (`deploy-update.yml`, generic provider URLs) — required by every installed client.
2. GitHub Actions with the signing secrets above.
3. Azure tenant/subscription for Artifact Signing.
4. macOS runner with the Apple certificate and notary key.
5. The code-signing gate for `openbots-sandbox.exe` interacts with Smart App Control; WP-R06 recorded that no
   SAC-configured machine was available.

## 8. Blocking P0s from earlier work packages

A public release cannot be approved while these remain open, independent of signing:

| Source | Blocker |
| --- | --- |
| WP-R05 | Authentication against real identity providers unverified; production pane/IPC untested |
| WP-R06 | `app.close()` hang and backend-registration loss after quit (2/2 reproducible) |
| WP-R07 | Durable pause not implemented; Stop does not pause the queue |
| WP-R08 | No extension host work, no marketplace package format |
| WP-13 | RL-01 (pipeline gated to another repository), RS-01 (update signature check disabled) |
| CI | hosted packaging jobs blocked by a billing restriction on this repository |

## 9. Proposed implementation plan (awaiting approval)

| Step | Work | Depends on |
| --- | --- | --- |
| WP13-B | Repo gate: parameterise `anomalyco/openbots` → repository variable; enable the desktop job here | approval |
| WP13-C | Turn on `verifyUpdateCodeSignature` and test an update end to end | WP13-B |
| WP13-D | Identity migration (`ai.openbots.desktop[.dev|.beta]`, `bots://`) with a documented user-data migration | approval of migration |
| WP13-E | Azure Artifact Signing account + secrets; sign desktop, CLI, sandbox, installer | account |
| WP13-F | Apple membership + Developer ID cert + notary key; notarize and staple DMG | account |
| WP13-G | Public download page + checksum/signature publication | WP13-E/F |
| WP13-H | Privacy policy, license, third-party notices | legal input |
| WP13-J | Final verification matrix on clean Windows/macOS hosts | all above |

## 10. Approval request

Gate A stops here. Three decisions and two purchases are required before Gate B:

1. **Repository gate** — run the release pipeline from `b20vineeth/openBots` (the jobs currently hard-code
   `anomalyco/openbots`), or keep releases in the upstream repository. This is a governance decision, not a technical one.
2. **Signing provider** — Azure Artifact Signing Basic ($9.99/month) is the cheapest route that matches the existing CI
   wiring. A CA-issued OV/EV certificate is the alternative if publisher identity requirements demand it.
3. **Identity migration** — moving to `ai.openbots.desktop*` and `bots://` changes user data paths, uninstall keys and the
   deep-link handler, so it must be a single coordinated change with a migration, or explicitly deferred.
4. **Apple Developer Program** ($99/year) and **Azure Artifact Signing** subscription — purchases, not to be made by me.
5. **Update signature verification** — re-enabling `verifyUpdateCodeSignature` will reject the currently unsigned test
   artifacts; confirm that internal test builds may continue unsigned while release builds are signed.

No certificate was purchased, no account created, no workflow modified, and no source file changed in this pass.
