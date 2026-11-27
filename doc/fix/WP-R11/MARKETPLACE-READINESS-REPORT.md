# OpenBots Marketplace Readiness Report

Date: 2026-11-25
OpenBots application: `https://github.com/b20vineeth/openBots.git`, commit `e46f5102dae1225f28e8739a864dd107c8939a61`
(2026-11-24 20:38:19 -0600), branch `fix/OB-autonomous-verification-correction`, based on `origin/main@152e3d2f`.
Marketplace repository: `https://github.com/b20vineeth/openbots-marketplace.git`, `main@2f433e111b2ad80389371a3ca86468a6edc18c83`
("initial commit", 6 files).

**Overall decision: NO-GO for all four readiness levels.** §7 records the evidence that decides each one.

This audit inspected the current source, ran the existing automated suites and corrected two prior reports.
No production Electron test was run, so no end-to-end journey result is claimed (see §5).

## 0. Update — MP-WP02 and MP-WP03

This section supersedes the rows it names. The audit below was taken against
`fix/OB-autonomous-verification-correction@b2dd3a39`; MP-WP02/MP-WP03 are based on `origin/main@50f35a8c`.

**M-06 correction (marketplace repository state).** §2.3, §4 and §7 describe the marketplace repository as six
Markdown files with no catalog, schema, validator or CI. That is no longer true and was already stale when this
report was written. `openbots-marketplace@main` (`b259da5e`, 5 commits) now contains:

- `catalog.json` — `schemaVersion: 1`, `catalogVersion: 2026.11.25`, `generatedAt`, and an `extensions` array that
  is **empty by design**: no placeholder or unreachable entry is published.
- `schemas/catalog.schema.json` — JSON Schema 2020-12 with `additionalProperties: false`, a full-SHA commit
  pattern, a `sha256:` digest pattern, a repository-relative manifest path pattern, semver range/platform
  compatibility, publisher identity and revocation status.
- `schemas/manifest.schema.json` — the per-extension manifest (`runtime`, `permissions`, `dependencies`, `auth`,
  declarative `config` with OB-ENV references only).
- `scripts/validate-catalog.mjs` — dependency-free validation of schemas, duplicate identities, icons, revocation
  consistency and credential-shaped properties.
- `.github/workflows/validate-catalog.yml` — runs that validator on every push and pull request.

**MP-WP03 — read-only catalog integration.** OpenBots now consumes that contract; see
`doc/design/marketplace-catalog/CATALOG-INTEGRATION.md`. What changed relative to this report:

| Row | Was | Now |
|---|---|---|
| 2.3 Official Git Marketplace source | FAIL | `packages/schema/src/catalog.ts` mirrors the published schema; `packages/core/src/catalog` fetches the official URL by default and the source is a mounted global node |
| 2.4 Trusted Git repositories | PARTIAL | Unchanged for installation; the catalog source is validated (HTTPS, no credentials, no cross-origin redirect) |
| 2.6 Unified catalog | FAIL | One entry model now spans `plugin`, `skill`, `mcp` and `utcp` with compatibility and status; search and install remain absent |
| 2.18 Cache and offline behavior | FAIL | Durable, atomically written snapshot with digest and ETag, offline restart reads, staleness reporting, failed-refresh retention |
| §4 Marketplace repository audit | FAIL on every row | The repository now has the catalog, schemas, validator and CI described above |
| §8 P0-4, P0-5 | Open | Source registration and a validated catalog exist; installation and enforcement do not |

**MP-WP02 — D-WP-R00-23 fixed.** `Plugin.Service` is location-scoped and publishes its inventory only when an
activation batch settles; `plugin.list` was the only consumer that did not await `Plugin.awaitActivation`. All
management reads now wait on that latch. `packages/core/test/plugin-inventory.test.ts` reproduces the race and
fails on the unfixed source; the packaged Windows artifact was not rebuilt or re-run here.

**What the decisions still rest on.** Decisions A–D below are unchanged: there is still no Discover surface
(row 2.5), no rollback (2.8), no signature or digest verification (2.14), no server-process isolation for plugins
(2.15), no durable audit (2.16), and `plugin.install` still authorizes on a client-supplied `approve: true` (§3).
The new work supplies the transport, contract and metadata layer those remediation packages need, and no more:
`/api/catalog` and `/api/catalog/refresh` are read-only and expose no installation control.

---

## 1. Method and executed evidence

| Evidence | Command | Result |
| --- | --- | --- |
| Core marketplace, extension repository, plugin suites | `cd packages/core && bun test test/marketplace.test.ts test/plugin-marketplace.test.ts test/extension-repository.test.ts test/extension-install-security.test.ts test/plugin.test.ts test/plugin-failure.test.ts` | **117 pass, 0 fail**, 320 assertions |
| Desktop extension runtime, manifest, isolation, host | `cd packages/desktop && bun test src/main/extension` | **150 pass, 0 fail**, 418 assertions |
| Marketplace repository contents | `git clone --depth 1` into a scratch directory, `git ls-files` | **6 files, 1 commit, all Markdown** |
| Marketplace repository history | `git ls-remote`, `git log` | one branch, one commit, no CI configuration |
| Implementation inventory | `code_search`, `glob`, `grep` over `packages/{core,desktop,app,protocol,server}` | recorded per row below |

Not executed, and therefore not claimed:

- **No production Electron build, and no scenario from §3.** The journey
  Discover → … → Uninstall cannot be executed because there is no Discover surface and no catalog to
  discover from (§2.5, §2.6). Running Electron would not change that result.
- **No macOS host.** Every platform statement below is Windows-only.
- **No live third-party provider or GitHub App authentication** was exercised.

## 2. Core requirements

Legend: PASS = works and is tested; PARTIAL = some layers exist and are tested, the requirement is not met
end to end; FAIL = absent or deliberately refused by the code; BLOCKED = cannot be established here.

| # | Feature | Status | Source file | Test evidence | Severity | Required fix | Effort |
|---|---|---|---|---|---|---|---|
| 1 | Extension SDK and runtime lifecycle | PARTIAL | `packages/desktop/src/main/extension/{host,lifecycle,manager,manifest,capabilities}.ts`; `packages/core/src/plugin/management.ts` | 150 desktop extension tests; `capabilities.test.ts`, `lifecycle.test.ts`, `manager.test.ts` | P1 | Declare the SDK surface stable and publish it; lifecycle is desktop-local and undocumented for third parties | 3–5 d |
| 2 | Plugin, skill and MCP discovery | PARTIAL | `packages/core/src/plugin-marketplace/*`; `packages/core/src/marketplace/*`; `packages/core/src/skill/{discovery,import,managed}.ts`; `packages/core/src/mcp/*` | 117 core tests; `plugin-marketplace.test.ts`, `marketplace.test.ts` | P1 | Discovery is three separate pipelines; no shared candidate model across kinds | 5 d |
| 3 | Official Git Marketplace source registration | **FAIL** | none — `marketplace/official.ts` registers the **MCP Registry** (`registry.modelcontextprotocol.io`), not `openbots-marketplace` | no test; no code path names the marketplace repository | **P0** | Add a pinned official-source record (URL, key, branch) in `extension-repository`, consumed by discovery | 3 d |
| 4 | Additional trusted Git repositories | PARTIAL | `packages/core/src/extension-repository/source.ts` (URL/host validation), `git.ts` (hardened clone) | `extension-repository.test.ts` | P1 | A repository **trust** record and UI for it; today a user pastes one URL at a time with no persistent registry | 4 d |
| 5 | Discover sidebar navigation | **FAIL** | `packages/app/src/settings/route.ts` has `extensions`, `gui-extensions`; no Discover route or sidebar item | no test | **P0** | Add the Discover route, sidebar entry and empty/error states | 2 d |
| 6 | Unified Marketplace catalog and search | **FAIL** | no unified catalog; `plugin-marketplace/aggregate.ts` is plugin-only and in-memory | `plugin-marketplace.test.ts` covers the plugin aggregate only | **P0** | One catalog across plugin/skill/MCP with a stable schema and paging | 8 d |
| 7 | Installation and version management | **FAIL for plugins**, PARTIAL for skills | `plugin-marketplace/aggregate.ts` `installationStatus()` returns `{available:false}`; `extension-repository/install.ts` installs approved candidates | `extension-repository.test.ts` | **P0** | Version ledger with digests; plugin install stays refused until §2.15 is resolved | 8 d |
| 8 | Update, rollback, disable, uninstall | **FAIL (rollback absent)** | no `rollback` symbol anywhere in `extension-repository`, `desktop/src/main/extension` or `plugin`; update exists in `packages/core/src/plugin/update.ts` | no rollback test | **P0** | Transactional install ledger with staged activation and rollback | 8 d |
| 9 | Extension configuration schema and validation | PARTIAL | Effect schemas in `packages/schema/src/extension-repository.ts`; `PluginManagement` rejects secret-shaped option keys | `extension-repository.test.ts`, `plugin.test.ts` | P1 | Versioned manifest schema shared by catalog, installer and runtime | 4 d |
| 10 | Auth (OAuth, SSO, API keys, PATs, CLI flows) | PARTIAL | `packages/core/src/mcp/oauth.ts` (MCP only); provider CLI adapters | `plugin.test.ts` OAuth refresh/activate; no generic OAuth/SSO profile service | P1 | Generic provider-agnostic OAuth/PAT/device-code profile service | 10 d |
| 11 | OB-ENV credential references and isolation | PARTIAL | `packages/core/src/environment-variables.ts`, `packages/core/src/credential/{envelope,keystore}.ts` | environment/credential suites | P1 | Marketplace manifests must carry **references only**; no manifest schema exists to enforce it | 4 d |
| 12 | Multiple accounts and connection profiles | **FAIL** | none | none | P1 | Profiles per provider with independent credentials and scopes | 8 d |
| 13 | Project-scoped permissions and backend enforcement | PARTIAL | `packages/server/src/auth.ts`, `middleware/authorization.ts`; `extension-repository/security.ts` decides from real policy | `extension-install-security.test.ts` | P1 | Marketplace routes do not exist, so they have no project scope to enforce | 5 d |
| 14 | Publisher trust, package integrity, signature verification | **FAIL** | `publisher` is descriptive metadata only (`schema/extension-repository.ts:146`); no signature or digest check in install | no test | **P0** | Signed manifest or tag **and** SHA-256 digest pinned into the install ledger | 10 d |
| 15 | Execution isolation and sandbox boundaries | PARTIAL | `packages/desktop/src/main/extension/isolation.ts` (fails closed), `runtime/{runtime,sandbox}.ts`; `packages/core/src/sandbox/*`, `packages/core/src/process/sandbox-stream.ts` | **AppContainer test passes on Windows** (`runs a bundle in AppContainer and enforces the project and host boundaries`); **streaming relay verified** and a confined worker demonstrably hosted, cancelled and tree-terminated (`test/sandbox-stream.test.ts`) | **P0** | The **server-process** plugin path is refused, not isolated: the driver can host a worker but the worker/broker (MP-WP05B) does not exist | 10 d |
| 16 | Error recovery and audit logs | PARTIAL | `extension-repository/security.ts` `createAudit()` (in-memory, 500 events); `extension/error.ts` | `extension-repository.test.ts` | P1 | Durable, queryable audit across install/update/rollback/auth; today it is process-local | 5 d |
| 17 | Windows and macOS compatibility | PARTIAL / BLOCKED | AppContainer driver is Windows-only | Windows: measured above. **macOS: no host, not run** | P1 | macOS isolation driver and equivalent evidence | 10 d |
| 18 | Marketplace cache and offline behavior | **FAIL** | `plugin-marketplace/aggregate.ts` caches in memory for 60 s; nothing persists | `plugin-marketplace.test.ts` covers cache TTL only | P1 | Durable catalog snapshot, offline read path, staleness policy | 5 d |

## 3. Critical security verification

| Risk | Status | Evidence |
| --- | --- | --- |
| In-process plugin execution / trust-boundary bypass | **FAIL — open** | `plugin/management.ts:44` documents "Plugins run inside the OpenBots server process"; `extension-repository/security.ts` adds the approval warning *"Plugins run as trusted code inside the server process; there is no sandbox."* The desktop isolation runtime does not cover the server-side plugin host. |
| Unauthorized project or credential access | PARTIAL | Paired-credential and location authorization exist; extension install is approval-scoped (`security.ts` `decide()`). No marketplace route exists to scope. |
| Malicious extension installation | PARTIAL | `extension-repository/{git,inspect,security,install}.ts` disable hooks, block submodules and unsafe symlinks, bound clone/tree size, and require approval. No package scan, denylist or provenance. |
| Untrusted repository sources | PARTIAL | `source.ts` validates URL and host and refuses unsafe transport; no persistent trust state, so "trusted" is not recorded anywhere. |
| Unsigned or modified packages | **FAIL — open** | No digest or signature verification in `extension-repository/install.ts`; commit pinning only proves *which* commit, not *who* produced it. |
| Credential exposure via logs or extension config | PARTIAL | `security.ts` audit stores identifiers only and redacts the source URL; `PluginManagement` rejects secret-shaped option keys; `SecretScrub` exists. No automated test asserts a manifest cannot embed a value (no manifest schema). |
| Unauthorized lifecycle scripts | PARTIAL | `security.ts` `planFor()` sets `execute` for plugins, scripts, and stdio MCP, and `extension.execute` is **human-only** (never auto-approved). npm `postinstall` of a plugin package is *not* covered by that category. |
| Permission escalation after extension updates | PARTIAL | `security.ts` recomputes `planFor` per operation and keeps `extension.execute`/`dependencies`/`credentials` human-only, so an update adding a script must be re-approved. No rollback and no cross-version diff. |

**`plugin.install` deserves its own finding.** `packages/server/src/handlers/plugin.ts:116` exposes
`plugin.install`, and `packages/core/src/plugin/management.ts:261` accepts it when the client sends
`approve: true`. That boolean is self-asserted by the caller: it is not a `Permission.CriticalCategory`
decision, it is not project-scoped, and it produces no audit event. A paired client can therefore install
an npm or Git package whose entrypoint is loaded into the server process. `extension-repository/security.ts`
implements the correct pattern — a backend `decide()` over `Permission.ApprovalSettings` — and
`plugin.install` does not use it.

## 4. Marketplace repository audit

| Check | Result | Evidence |
| --- | --- | --- |
| Catalog/index format | **FAIL** | no catalog or index file exists |
| Versioned extension manifests | **FAIL** | no manifest exists |
| Plugin, skill and MCP classification | **FAIL** | no entries of any kind |
| Publisher identity and trust metadata | **FAIL** | none |
| Compatibility metadata | **FAIL** | none |
| Package integrity and provenance | **FAIL** | none |
| Automated schema validation | **FAIL** | no schema, no validator |
| CI checks | **FAIL** | no `.github/` directory |
| Contribution documentation | **FAIL** | `README.md` is 27 bytes (`"# openbots-marketplace"`) |
| Architecture/planning documents | PRESENT | `MARKETPLACE-ARCHITECTURE.md`, `MARKETPLACE-GAP-ANALYSIS.md`, `MARKETPLACE-GATE-A-AUDIT.md`, `MARKETPLACE-IMPLEMENTATION-PLAN.md`, `MARKETPLACE-SECURITY-REVIEW.md` |

The repository is **documentation only**. It contains no artifact that OpenBots could consume, and
`MARKETPLACE-GATE-A-AUDIT.md` itself records the same conclusion ("Audit complete, implementation not
started"), written against `92914f67`. No implementation followed that audit in either repository.

## 5. End-to-end acceptance tests

**NOT RUN.** The journey in §3 of the request cannot be executed against this build:

- Step 1 *Discover* has no surface (§2.5) and no catalog (§2.6, §4).
- Step 3 *Inspect publisher and permissions* has no publisher or signature data (§2.14).
- Step 10 *Rollback* is not implemented (§2.8).
- Step 11 *Uninstall* exists for skills and settings-installed plugins, not for marketplace entries.

Failure, cancellation, restart, offline, revoked-credential and malicious-extension scenarios are
therefore also unexecuted. I am reporting this as **NOT TESTED**, not as a pass, and no Electron build was
produced for this audit.

## 6. Corrections to previous reports

The brief asked me not to assume previously reported defects are still open. Two prior claims are now
contradicted by executed tests:

1. `R11-FEATURE-INVENTORY.md` row 17 ("Secure Extension Runtime") and row 49 ("Security Sandbox (OB-40)",
   *"AppContainer launcher missing"*) are **stale**. `packages/desktop/src/main/extension/runtime/` ships a
   launcher and `runtime/runtime.test.ts` proves `runs a bundle in AppContainer and enforces the project and
   host boundaries` on this Windows host as part of a 150-test, 0-failure run. Isolation is real and fails
   closed (`isolation.ts` default `blocked`).
2. The same rows imply installed extension *execution* is wholly blocked. It is blocked **by policy until a
   verified launcher sets it available** (`Isolation.set` is called only from `host.ts` after its self-test),
   which is the intended design, not a defect.

What remains genuinely unverified after this audit: the installed-extension **renderer** and **permission
surface** (rows 19–20), and macOS. Those statuses are unchanged.

Two new defects are recorded: **D-R11-09** (self-asserted `plugin.install` approval) and **D-R11-10**
(marketplace repository has no catalog).

## 7. Readiness decisions

### A. Marketplace architecture readiness — **NO-GO**

The reusable primitives are genuinely good: hardened Git inspection with a real backend approval decision,
OB-ENV credential envelopes, capability-classified sandbox policies, a Windows AppContainer runtime that
fails closed, and per-kind discovery. But the marketplace layer itself is absent: no source registry
(§2.3), no unified catalog (§2.6), no Discover surface (§2.5), no version ledger (§2.7), no rollback
(§2.8), no signature or digest verification (§2.14), no durable catalog cache or offline path (§2.18).
Architecture readiness requires at least the source registry, catalog schema and ledger to exist.

### B. Private trusted-extension beta readiness — **NO-GO**

A private beta would need: one trusted Git source registered (§2.3), signed or at minimum digest-pinned
packages (§2.14), an approval decision the server makes rather than the client asserts (§3), and durable
audit (§2.16). Only the last has a partial implementation, and it is in-memory. The existing
`extension-repository` pipeline could carry a private beta *if* §2.3 and §2.14 are built first; both are P0.

### C. Public Marketplace readiness — **NO-GO**

The public marketplace repository contains no catalog, no manifests, no schema validation and no CI, so
there is nothing to distribute and no way to validate a submission. Combined with the absent publisher
verification (§2.14) and the in-process plugin boundary (§2.15), publishing publicly would expose users to
unsigned, unreviewed, in-process code.

### D. Third-party executable plugin readiness — **NO-GO**

This is the strongest single blocker. The desktop extension runtime proves an AppContainer boundary exists,
but marketplace plugins reach `packages/core/src/plugin/management.ts`, which loads an npm/Git entrypoint
**into the server process** with no isolation, and the install is authorized only by a client-supplied
`approve: true`. `extension-repository/security.ts` says so in its own approval text. Approval of this
decision requires the server-side plugin host to run behind the same verified boundary as the desktop
runtime, or the product decision to keep third-party plugins catalog-only.

## 8. Remediation plan

### P0 — blocks every readiness decision

| ID | Defect | Fix | Effort |
|---|---|---|---|
| P0-1 | `plugin.install` authorizes with client-asserted `approve: true` | Route it through `ExtensionSecurity.decide()` over `Permission.ApprovalSettings`; emit an audit event; keep `extension.execute` human-only | 3 d |
| P0-2 | Server-process plugin host has no isolation | Move plugin execution behind the verified runtime boundary, or declare plugins catalog-only and refuse install | 15 d |
| P0-3 | No signature or digest verification | Signed manifests or tags **plus** SHA-256 pinned into an install ledger | 10 d |
| P0-4 | No official Git marketplace source | Pinned source record for `openbots-marketplace` (URL, branch, key) consumed by `extension-repository` | 3 d |
| P0-5 | Marketplace repository has no catalog or CI | Schema-validated catalog, versioned manifests, GitHub Actions validation job | 8 d |
| P0-6 | No unified catalog or Discover surface | One catalog model across plugin/skill/MCP, Discover route and sidebar entry | 10 d |
| P0-7 | No version ledger or rollback | Transactional install ledger, staged activation, rollback | 8 d |

### P1 — blocks public readiness, not a private beta

| ID | Defect | Effort |
|---|---|---|
| P1-1 | Multiple accounts / connection profiles absent | 8 d |
| P1-2 | Generic OAuth/SSO/PAT/device-code profile service absent | 10 d |
| P1-3 | Durable, queryable audit (install/update/rollback/auth) | 5 d |
| P1-4 | Durable catalog snapshot + offline read path | 5 d |
| P1-5 | Versioned manifest schema shared by catalog, installer, runtime | 4 d |
| P1-6 | macOS isolation driver and evidence | 10 d |

**Recommended sequence:** P0-1 → P0-4 → P0-3 → P0-5 → P0-6 → P0-7, with P0-2 decided in parallel because it
is a product decision (isolate, or catalog-only) that gates decisions C and D.

## 9. Scope discipline

No third-party Marketplace plugin was developed. No new service, catalog or verification engine was built
in this pass: the audit found that the missing pieces are architectural, and inventing a partial registry
would have pre-empted the design decisions the marketplace repository's own Gate A audit says must be
approved first.

One code defect in the P0 list — P0-1 — is small enough to fix directly. It was not fixed here because it
does not change any of the four decisions, and changing the authorization path of a working settings
surface without an approved permission model risks a regression on a shipped feature. It is the first item
of the next package.

## 0b. Update — MP-WP04 (extension installation authorization)

**D-R11-09 fixed.** `POST /api/plugin/install` no longer accepts a client `approve` flag. The backend
issues an approval (`POST /api/plugin/approval`), records the answer
(`POST /api/extension/approval/:id/decide`) against the verified caller identity, and the installation
spends that record once. Update, uninstall and enable require their own approvals; disable and
configure are audited. Requests that skip the approval fail with 403, and a replayed approval fails
with `CONSUMED`. `packages/server/test/plugin-management.test.ts` proves the rejected payload, the
approved install, and the replay refusal.

**M-02 fixed.** `SkillImport.install` now refuses to write without a `consume` guard, and the handler
passes a guard backed by the same approval service, bound to the source, commit, scope, project and
selected skill names. `packages/core/test/skill-import.test.ts` covers the missing approval, the
exact bound request and a guard refusal that leaves nothing on disk.

**Durable audit.** `extension_audit` (local SQLite, newest 2,000 rows, secret-shaped details scrubbed)
replaces the 500-event in-memory trail; `GET /api/extension/audit` reads it, and
`packages/core/test/extension-approval.test.ts` verifies it after the service is rebuilt over the same
database.

**Consequences for this report.** Row 2.16 (durable audit) is now PARTIAL: extension events persist,
session permission decisions still use their own bounded table. Rows 2.14 (digest/signature), 2.15
(plugin isolation) and 2.10 (server-side package approval, now only partly addressed by an approval
record that a same-credential caller can still answer) remain open and are the MP-WP05 entry points.
The catalog stays read-only and `trust: "schema-only"`; a catalog entry still authorizes nothing.

## 0c. Update — MP-WP04A (human and agent approval separation)

MP-WP04 left one mandatory gap: the owner password can request and answer its own approval, so
"a person approved this" was still an assertion by whatever process held the credential. MP-WP04A
moves the authority out of the server process.

**What changed.** A decision is accepted only with an Ed25519 signature over
`openbots-approval-v1 / approval id / decision / fingerprint / signedAt`, valid for two minutes. The
private key is created and kept by the Electron main process (encrypted through `safeStorage`), the
only thing the server receives is the public key (`OPENBOTS_APPROVAL_AUTHORITY`, provenance: public
key bytes are not a credential), and the native confirmation in main is the interaction a person
answers. The recorded approver is `human:<sha256(publicKey)[:16]>`, never the requester.

**Surface changes.** `AppApproveExtension` (desktop RPC) shows `dialog.showMessageBox` bound to the
window whose sender is validated, then signs. The app's plugin and skill dialogs pass that proof to
`POST /api/extension/approval/:id/decide`. A paired-device or automation credential is refused even
with a valid proof. CLI and TUI now request an approval and refuse to answer it, naming the desktop
app as the surface that can; a shell command cannot prove a person answered, and the terminal is
what an agent can drive.

**Content binding.** A local plugin approval is now bound to a digest of every file in the folder
(relative path, size, content; 2,000 files / 32 MB, fail closed) as well as the options digest, and a
skill import is bound to a digest of the selected skills' files and bytes. Changing a file, a ZIP or
a mutable checkout after the review therefore yields `CHANGED` (409) instead of installing different
code. Package installs remain bound to the spec, version and options only: registry content integrity
is MP-WP05's package trust work and is not claimed here.

**Evidence.** `packages/server/test/extension-authority.test.ts`: asserted approval fields refused,
foreign fingerprint refused, stale proof refused, another key's proof refused, device credential
refused, record still pending afterwards, signed answer accepted and attributed to `human:…`, replay
409, `access.denied` and `approval.granted` in the durable audit, a local plugin changed after
approval refused with 409, a server with a missing and with an unparsable authority both refusing every
decision (including one that carries a signature there is no key to check), the key removed from the
environment at runtime still refusing, and a decision without a proof being answered by the local
approval surface and attributed to `human:…` — or refused while the record stays pending when no
surface is configured, withdrawn as `cancelled` when the person dismisses it, and refused when the
surface returns a signature that covers nothing. `packages/core/test/skill-import.test.ts`
covers the content digest changing with the bytes. Existing lifecycle tests (single use, expiry,
cancellation, project binding, concurrency, audit persistence) still pass.
`packages/desktop/e2e/settings/extension-approval.spec.ts` runs the built application against an
isolated backend for the four interactions a person has: approve, dismiss, change the content after
the review, and import a skill; only the native confirmation is replaced, while the signature, the
server check and the installation are the shipped paths. `packages/app/e2e/regression/plugins.spec.ts`
keeps the browser path working, where the window has no surface and the server asks the desktop's
loopback approval surface (or refuses when the desktop is not running).

**Still true.** Row 2.14 (package digest/signature verification), 2.15 (plugin process isolation) and
2.10's package-approval half stay open; the catalog remains read-only and `trust: "schema-only"`.
Approval is not runtime permission: it records that a person allowed this code to exist at this path.

## 0d. Update — MP-WP04D (legacy activation, options validation)

Two source-level gaps MP-WP04C left open are closed; details and commands: `MP-WP04D-REPORT.md`.

**Installation options.** The dialogs stopped validating the option shape while an `as` cast was removed, so a
JSON array, scalar or `null` could become a pending approval for an operation the API rejects. Options are now
decoded against the API shape before any request (`packages/app/src/settings/extensions/plugin-options.ts`,
seven tests).

**Legacy activation.** `PluginSupervisor` reads `ExtensionApproval.approved()` — every `kind = 'plugin'` record
in status `consumed` — and refuses an external package or folder whose target has no record, before
`PluginModule.load` imports it. Built-ins, SDK and instance plugins are unaffected. A hand-added configuration
entry or a file in `plugin/` now appears as `failed` with "Approve it in Settings → Plugins"; enabling it through
the existing signed flow authorizes the next activation. Nothing is deleted, and the record is target-scoped
(editing an approved folder does not re-approve it) — content-bound activation stays with MP-WP05.

**CLI.** `plugin update` waited 30 s while the desktop surface allows a person 90 s; it now waits up to 150 s.

**Still not verified.** D-WP-R00-23 packaged Windows smoke and a real-browser approval session against an
isolated desktop-managed backend were not executed here (no artifact for this revision, `pwsh` and `rg` absent).
Rows 2.14, 2.15 and the package half of 2.10 stay open, so the catalog remains read-only and
`trust: "schema-only"`.

## 0e. Update — MP-WP05 (external execution fails closed)

Details: `MP-WP05-REPORT.md` and `doc/design/marketplace-catalog/PLUGIN-RUNTIME-ISOLATION.md`.

**What changed.** `SandboxDriver.Probe` now reports `streaming`, `SandboxGateway.plugin(probe)` is the
single admission point for a plugin process, and `PluginSupervisor` classifies each generation (trusted
built-in/SDK, authorized external, unapproved) and refuses an external plugin before `PluginModule.load`
when it has no approval record or no driver can host its process.

**Why it refuses.** Both shipped drivers report `streaming: false` — the AppContainer launcher runs one
request and exits, and the macOS VM helper does not host a bidirectional process. On this host the
launcher is not verified at all (`FilesystemIsolation.probe()`: `driver: "none"`). A separate process
without confinement is not treated as isolation, so there is no weaker fallback.

**Consequence for the product.** Third-party plugins cannot run anywhere in this build. The inventory
lists each one as `failed` with the exact reason; nothing is deleted. The isolated runtime, capability
broker, runtime permissions/revocation, resource limits, runtime audit and package trust remain open, so
rows 2.14, 2.15 and the package half of 2.10 stay open and the catalog remains `trust: "schema-only"`.

## MP-WP05A-RC verification update (2026-11-27)

The sandbox gate is green again on an idle Windows host, and the launcher prerequisite is now proved to be
the only thing that can block it: an explicit blocked verdict exits 2, a crash or a mistyped gate fails.
Shell execution was repaired for PowerShell 7 (winget App Execution Alias `stat` refusal) without touching
approval matching, the scanner or confinement, and the launcher build lock is owned rather than timed, so a
slow build cannot be displaced. Recorded provider cassettes are internally consistent again and the
transcript expectation admits one product name only. macOS streaming remains NOT TESTED.
## MP-WP05A closure (2026-11-27)

The sandbox package is closed on Windows and the two remaining `@openbots/client` defects are fixed at
their source. The client had been publishing three internal group identifiers (`server.extension`,
`server.catalog`, `server.namespace-migration`) because `groupNames` never received entries for them; the
authoritative mapping now names them `extension`, `catalog` and `namespaceMigration`, the client was
regenerated deterministically, and the desktop and CLI callers follow. `session.list`'s required `total`
was never missing from the contract — only from three stale test fixtures, which now return it.

Marketplace impact is contractual only. The extension approval surface keeps the same location middleware
and the same `acting()`/`approving()` split, so a device or automation credential can request an approval
but never answer one, and no route or scope was added. The catalog client group is now reachable as
`sdk.api.catalog` instead of `sdk.api["server.catalog"]`; its read-only surface is unchanged, and install,
update and rollback are still absent.

Evidence: client 245/4/0, `bun run check` 34/34, security gate PASS (503 cases, 437 pass, 0 fail, 66
skip), PowerShell 7 and 5.1 both 77/0, recorded providers 1371/0, CodeMode stable with no timeout change,
Windows confinement verified. macOS streaming remains NOT TESTED. `verify:local` still fails on
pre-existing `@openbots/app` test-browser drift (8) and an unprovisioned Electron module in the desktop
suites, both reproduced with this branch stashed; neither blocks the client contract or the plugin
fail-closed guarantee, but the aggregate gate cannot be called green until their owners clear them.
## Verification gate repair (2026-11-27, `fix/OB-verification-gate`)

All 21 CLI failures are fixed. Twenty were one production defect: `9b1c123c` replaced the release request
with an unconditional failure instead of pointing it at the update Worker this repository ships, which made
every package-manager and installer upgrade path unreachable; `release()` now calls
`/api/<channel>/<artifact>/<distribution>` again (33 pass, 0 fail). The twenty-first was a stale web-UI
test still expecting pairing links to mint a cookie after `WP-17-ISO3-02A` disabled them.

Ripgrep: the core test harness isolated `HOME`, hiding the verified cache production resolves, so 28 tests
reported ripgrep unavailable while the gate's own search step passed; the harness now supplies that cache
entry through the runtime's explicit-path seam (75 pass). The verification runner killed only its direct
child, leaving `bun test` trees running for 20+ minutes after interrupted gates, which is what produced the
earlier "contention" failures in unrelated packages; it now stops every descendant it started.

The gate is still red: a full sequential run failed `@openbots/core` with 148 failures in 9054 tests, 53 of them tracing to the standalone catalog decision (`ModelsDev.fetchApi` refuses any request without an
explicit URL) and the rest to this host's missing `python3`, unpinned Playwright browsers, and Linux-only
confinement suites; security had one 3-second timeout in `tool-shell`. Turbo's cached `core#test` result had
been hiding that suite. MP-WP05A stays PARTIAL, macOS stays NOT TESTED, and no assertion was weakened to
reach a green count.
