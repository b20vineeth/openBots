# WP-14 — official extension extraction: Gate A audit and boundary record

Branch `feature/OB-official-extensions`, base `origin/main@8a5c2039`. Executed 2026-11-23.

# Status: BLOCKED — extraction not started

WP-14 §2 says: *"Do not begin extraction if the extension framework has unresolved mandatory security or
lifecycle defects."* The framework is missing the one mechanism the whole package depends on: **EXT-04, the
Common Services SDK, was never implemented in WP-R08** (that package delivered manifest declarations and the
install compatibility gate; it explicitly recorded EXT-04, EXT-08, EXT-23 and the UI contribution points as not
started). There is therefore no authorized service surface for an extension process and no way for an extension
to contribute the Environment, Knowledge Base or Scheduler screens.

Extracting the three modules today would mean moving three working interfaces into packages that cannot call the
services they need, or giving them unrestricted access to application internals — both of which the brief forbids
(§6: "must use authorized SDK capabilities rather than unrestricted access to internal application services").
I did not do that. This report records the audit, the responsibility matrix, the disable policies and the exact
prerequisite gap, and lands one guard that protects the boundary during extraction.

## 1. Where the three modules live today

| Concern | UI | Shared service | Storage |
|---|---|---|---|
| Environment | `packages/app/src/settings/environments/{environments.tsx, environment-details.tsx, environment-format.ts}` | `packages/core/src/environment/`, `environment.ts`, `environment-profile.ts`, `environment-variables.ts`, `credential.ts` + `credential/` | existing core database / credential keystore |
| Knowledge Base | `packages/app/src/knowledge/{screen.tsx, model.ts, context.ts, picker.tsx}` | `packages/core/src/knowledge-base.ts`, `knowledge.ts`, `knowledge-text.ts` | existing core database |
| Scheduler | `packages/app/src/scheduler/{dashboard.tsx, model.ts, command-dialog.tsx, schedule-dialog.css}` | `packages/core/src/schedule/`, `schedule.ts` | existing core database |

The split the brief asks for already exists at the service layer: **all encryption, resolution, authorization,
context assembly and scheduling execution are in `packages/core`**, and the interfaces are in `packages/app`.

## 2. Core versus extension responsibilities (verified, not proposed)

| Capability | Owner today | Must stay in core |
|---|---|---|
| Credential encryption, keystore, resolution | `packages/core/src/credential*` | yes |
| Project authorization | `packages/core/src/project*` | yes |
| Environment variable storage and scoping | `packages/core/src/environment*` | yes |
| Knowledge storage and context assembly | `packages/core/src/knowledge*` | yes |
| Scheduler execution runtime | `packages/core/src/schedule*` | yes |
| Extension lifecycle | `packages/desktop/src/main/extension/*` | yes |
| Environment / Knowledge / Scheduler management UI | `packages/app/src/...` | **extraction candidate** |

## 3. Boundary guard added

`packages/core/test/package-boundary.test.ts` asserts that **no file under `packages/core/src` imports
`@openbots/app`, `@openbots/desktop`, `@openbots/gui-extensions` or `@openbots/tui`**. That is the invariant §4
depends on ("Do not make core authentication or credential resolution dependent on an optional UI extension"): if
a feature UI becomes an extension that can be disabled, core must keep working without it. The test scans every
`src/**/*.{ts,tsx}` file, extracts static and dynamic import specifiers, and fails with the offending
`file → specifier` list.

It passes today — core has no UI dependency — so it is a regression guard, not a fix. It is deliberately narrow:
it checks the direction the extraction could break.

## 4. Disable, revoke and delete policies (defined, unimplemented)

These distinctions are required by §7/§8/§9 and do not exist yet, because they belong to the SDK's capability
layer:

| Action | Must mean | Must not mean |
|---|---|---|
| Disable the Environment **interface** | the management screens stop being contributed | credentials stop resolving for other capabilities |
| Revoke a credential | that credential no longer resolves anywhere, and the revocation is audited | other credentials are touched |
| Remove credential access permission | the extension's capability call is denied | the stored secret is destroyed |
| Delete a credential | the stored secret is erased, with explicit authorization and an audit record | reversible by re-enabling an extension |

For Knowledge Base: disabling stops that provider's registration and retrieval; entries are preserved.
For Scheduler: disabling stops new extension-owned jobs, preserves definitions and history, and follows the
approved cancellation policy for running jobs; revoked project authorization blocks execution regardless of
extension state.

## 5. Requirement tracker

| ID | State |
|---|---|
| OEX-01 existing module audit | **Done** (this report) |
| OEX-02 core/extension boundary | **Partially done** — matrix defined and guarded by a test; no SDK surface |
| OEX-03 Environment extraction | BLOCKED (no Common Services SDK, no UI contributions) |
| OEX-04 Knowledge Base extraction | BLOCKED (same, plus no context-provider contract) |
| OEX-05 Scheduler extraction | BLOCKED (same; scheduler runtime stays in core by design) |
| OEX-06 Common Services SDK integration | **BLOCKED — prerequisite absent in WP-R08** |
| OEX-07 extension manifests | Not started (no official package layout exists yet) |
| OEX-08 independent versioning | Not started |
| OEX-09 independent lifecycle | Existing built-in enable/disable only |
| OEX-10 data migration | Not applicable yet: no storage moved, so nothing to migrate |
| OEX-11 backward compatibility | Preserved trivially — nothing moved |
| OEX-12 permission enforcement | Not started for these modules |
| OEX-13 credential security | Unchanged and still core-owned |
| OEX-14 automatic context retrieval | Unchanged (`knowledge*` remains core) |
| OEX-15 background scheduler execution | Unchanged (`schedule*` remains core) |
| OEX-16/17 independent updates and rollback | Not started |
| OEX-18 existing UI preservation | Preserved trivially — no UI changed |
| OEX-19 cross-platform verification | NOT RUN; macOS BLOCKED |
| OEX-20 developer documentation | Not written beyond this report |

## 6. What has to exist before extraction can begin

1. **Common Services SDK (WP-R08 Gate C)** — a capability-checked facade (`credential`, `storage`, `context`,
   `scheduler`, `notification`, `logger`, …) with a permission grant table, so an extension never receives raw
   application objects.
2. **UI contribution points with validation (WP-R08 EXT-23/EXT-08)** — settings page, project settings section,
   command menu — so the three interfaces can move without a second navigation system.
3. **Context provider contract + orchestrator (WP-R08 EXT-11/12, WP-R10 Gate G)** for the Knowledge Base
   registration requirement.
4. **Scheduler capability surface** that separates job *definitions* (extension-owned) from *execution*
   (core-owned background service), so disabling an extension cannot orphan a running job.

Until those exist, the correct state of WP-14 is BLOCKED, and no module was moved.

## 7. Verification

| Command | Result |
|---|---|
| `packages/core`: `bun test test/package-boundary.test.ts` | **1 pass, 0 fail** |
| repo root: `bun run check` | **34/34 tasks successful** |

Not run: OET-01…OET-40 (no extracted extensions exist), stress 0/640, real application verification (0 of 20
steps), packaged Windows and macOS **BLOCKED**.
