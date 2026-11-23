# WP-13 — production packaging, signing and release management

Branch `fix/OB-release-identity`, base `origin/main@8a5c2039`. Windows 11 x64, Bun 1.4.4, JDK 21.
Executed 2026-11-23.

# Final status: BLOCKED

Blocked on external credentials and artefacts that cannot be produced on this host, not on missing code. Two
production packaging defects were fixed and are covered by tests (§3). Nothing was published, signed, notarized
or tagged, and no paid service or certificate was obtained.

## 1. Audit: what exists

| Area | State |
|---|---|
| Packaging framework | `electron-builder` via `packages/desktop/electron-builder.config.ts`, three channels (`dev`, `beta`, `prod`) with per-channel `appId`, product name, publish feed, deb/rpm metadata |
| Windows targets | NSIS installer, `signtoolOptions.sign → signWindows`, sandbox launcher shipped as `extraFiles` beside the executable |
| macOS targets | dmg + zip, hardened runtime, entitlements file, custom `macCodeSign` wrapper, `notarize: true` |
| Protocol registration | `openbots://` declared per channel |
| Update plumbing | `electron-updater` with a generic feed per channel (`https://openbots.ai/update/api/{beta,latest}/desktop/openbots/`) |
| Release automation | `.github/workflows/publish.yml` (build, sign, publish, npm) plus `deploy*.yml` |
| Identity | `packages/desktop/src/main/constants.ts`, `electron-builder.config.ts`, `scripts/{copy-metainfo,dev-electron,bench-startup}.ts` |

## 2. Blocking findings (no code change made — approval or credentials required)

### B-01 — the approved identity table contradicts a completed migration

WP-13 §5 approves `ai.openbots.desktop` / `.dev` / `.beta` and flags `ai.openbot.desktop` as inconsistent. The
repository records the opposite history:

- `packages/desktop/src/main/lifecycle/profile-migration.ts`: *"The application identity moved from
  `ai.openbots.desktop*` to `ai.openbot.desktop*`"*.
- `packages/desktop/src/main/lifecycle/profile-migration.test.ts` asserts that `com.openbots.editor` has
  `"no-predecessor"` and that the legacy directory is never modified or removed.

So `ai.openbot.desktop*` is the **current** identity and `ai.openbots.desktop*` is the **legacy** one. Renaming to
the table's values would reverse that migration and point existing users at a directory that holds the old data —
a data-migration change that §41 requires explicit approval for. **Not changed.** Decision needed:
adopt the table (and migrate again) or amend the table to the shipped identity.

### B-02 — the release pipeline cannot run in the approved repository

`.github/workflows/publish.yml` gates every job on `github.repository == 'anomalyco/openbots'`; the same condition
appears in `deploy*.yml`, `stats.yml` and `models-snapshot.yml` (13 occurrences). In `b20vineeth/openBots` **no
release job can ever execute**, so no production artefact can be built, signed or published.

Changing the condition is a one-line edit per job, but it **arms a publication pipeline**: `publish.yml` also
triggers on pushes to `ci`, `dev`, `beta`, `fix/npm-native-binary-install` and `snapshot-*`, and it holds
`contents: write` and `packages: write`. Arming it without an approval gate would allow a branch push to publish
releases and npm packages, which §16/§41 forbid. The deploy workflows additionally target infrastructure that
belongs to the upstream project.

**Not changed.** Required decision: re-point `publish.yml` at `b20vineeth/openBots` **and** replace its
branch-push triggers with `workflow_dispatch` inside a protected environment, before any run is authorized.

### B-03 — signing, notarization, SBOM and distribution

No Windows signing service (`signtoolOptions.sign → signWindows` requires a configured service), no Apple
Developer ID certificate, no notarization credentials, no packaging host for macOS, and no domain or hosting
approval. Every corresponding requirement (REL-05…REL-07, REL-22…REL-26, REL-31, REL-32) is **BLOCKED**, and no
unsigned artefact is presented as production-ready.

## 3. Defects fixed

### D-R13-01 — a published build installed unsigned Windows updates (P0, fixed)

`packages/desktop/electron-builder.config.ts` set `verifyUpdateCodeSignature: false` for **every** channel,
including `prod`. A shipped build would therefore accept an update package that carries no publisher signature,
so a tampered or third-party feed could install arbitrary code (RT-38…RT-41).

Fixed: `verifyUpdateCodeSignature: channel !== "dev"`. `beta` and `prod` now require the publisher signature; `dev`
keeps verification off because a development build is unsigned and could never satisfy it.

### D-R13-02 — the protocol scheme was declared twice (P2, fixed)

All three channels declared `schemes: ["openbots", "openbots"]`. A scheme is registered once; the repeated entry is
an invalid declaration and the defect WP-13 §5 lists as "duplicate `openbots` protocol declarations".

Fixed to `schemes: ["openbots"]` in `getBase`, `beta` and `prod`.

Note: WP-13 §5 approves `bots://` while the shipped scheme is `openbots://`. Renaming a registered protocol changes
existing links and is deferred with B-01, not silently changed.

## 4. Verification

| Command | Result |
|---|---|
| `packages/desktop`: `bun test electron-builder.config.test.ts` | **13 pass, 0 fail** |
| `packages/desktop`: `bun check --no-script` | no type errors in 1,084 files |
| repo root: `bun run check` | **34/34 tasks successful** |

The channel test now also asserts, per channel, that `win.verifyUpdateCodeSignature` is `true` for `beta`/`prod`
and `false` for `dev`, and that the flattened protocol schemes equal exactly `["openbots"]` — so a future
regression to `false` or to a duplicated declaration fails the suite.

## 5. Requirement summary

| Requirement | State |
|---|---|
| REL-01 application identity | BLOCKED on B-01 decision |
| REL-02 branding | Unchanged and not verified on a packaged build |
| REL-03 Windows packaging | Config present; **no installer built** — BLOCKED (no signing service, packed build not attempted) |
| REL-04 macOS packaging | BLOCKED (no macOS host) |
| REL-05 Windows signing | BLOCKED (no signing service) |
| REL-06 macOS signing | BLOCKED (no certificate) |
| REL-07 notarization | BLOCKED (no Apple account) |
| REL-08 automatic updates | Existing electron-updater retained; not exercised |
| REL-09 update signature verification | **Fixed for beta/prod** (D-R13-01); negative tests RT-38…RT-41 NOT RUN |
| REL-10 release channels | Per-channel feed and appId exist; cross-channel prevention NOT RUN |
| REL-11 version management | Not audited against a release tag |
| REL-12 GitHub release automation | BLOCKED (B-02) |
| REL-13…REL-21 packaged verification | BLOCKED (no packaged artefacts) |
| REL-22…REL-25 licensing, SBOM, scanning, legal | NOT RUN — no SBOM or scan produced, no legal document drafted |
| REL-26 distribution infrastructure | BLOCKED (approval) |
| REL-27 rollback strategy | Not written |
| REL-28 release monitoring | NOT RUN |
| REL-29 installation documentation | Not written |
| REL-30 final acceptance | **BLOCKED** |
| REL-31 Windows ARM64, REL-32 Linux | Deferred (P1) |

## 6. What must happen before any publication

1. Decide B-01 (identity table vs shipped identity) and, if the table wins, approve and implement the data
   migration before the identity changes.
2. Approve and apply the B-02 workflow change (re-point to `b20vineeth/openBots`, replace branch-push publication
   with a protected `workflow_dispatch`).
3. Provide signing/notarization credentials through CI secrets and a macOS build host; then build, sign and verify
   the RT-07…RT-31 matrix on real artefacts.
4. Run the negative update tests (RT-38…RT-42) against a signed build; the config now supports them, but none ran.
5. Produce SBOM, vulnerability scan and license notices (REL-22…REL-25) and draft the legal documents.
6. Only then request publication approval (§41).
