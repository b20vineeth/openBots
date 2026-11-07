# OB-40R…OB-40X: updated roadmap after the macOS feasibility gate

Supersedes the sequencing in `05-plan-risks-and-release.md` where they differ. Planning only; no
package below is implemented. The macOS driver moves to the front because it is the feasibility gate
for default-on enforcement.

## Dependency summary

```
OB-40R (macOS driver prototype + budget-contract decision)
   └── OB-40S (runtime compatibility: Windows grants + macOS toolchain grants)
          ├── OB-40T (shell + PTY through the gateway)
          │      └── OB-40U (MCP / plugin / custom CLI / background)
          ├── OB-40V (network policy enforcement)
          └── OB-40W (startup verification + cleanup)
                    └── OB-40X (default-on + release validation)
```

## OB-40R — macOS confinement driver

- **Dependencies:** none; requires a real macOS host and an Apple Developer ID for the signing half.
- **Deliverables:** Seatbelt launcher (deny-default SBPL, path parameters, apply-before-exec, process
  group), `SandboxDriver` implementation, profile-renderer unit tests, MAC-01…MAC-14 results, and a
  written decision on per-platform budget requirements (active-process limit and tree memory).
- **Risks:** private/deprecated API; no per-tree process or memory guarantee; profile mistakes that
  either over-grant or break toolchains; signing/notarization surprises.
- **Acceptance:** MAC-01…MAC-10 and MAC-12 pass on the oldest supported macOS and the current one;
  MAC-11 passes for a signed, notarized build; the driver never reports `verified` without all of it;
  the budget decision is documented and reflected in `ProcessBudget`.
- **Tests:** MAC-01…MAC-14 on hardware; unit tests for profile rendering and path escaping on any host.

## OB-40S — Runtime compatibility

- **Dependencies:** OB-40R for the macOS side; Windows grants can start immediately.
- **Deliverables:** signed allowlist (Bun, Node, Git, package managers, build tools, test runners) for
  both platforms; cache/config redirection into the execution temp tree; sanitized Git config and
  disabled credential helpers; junction/realpath checks; per-runtime compatibility fixtures.
- **Risks:** toolchain grants widen the boundary; Windows SDK registry/env dependencies; macOS
  toolchain layouts differ between Homebrew, nvm, and system installs.
- **Acceptance:** each runtime installs/builds/tests a real sample project under confinement; no
  profile-wide grant exists; a missing grant produces a named refusal, not a fallback.
- **Tests:** Windows: real Bun/Node/Git/npm/vitest runs under AppContainer. macOS: MAC-08…MAC-10 plus
  package-manager and build-tool variants.

## OB-40T — Shell and PTY enforcement

- **Dependencies:** OB-40R/S.
- **Deliverables:** `ExecutionGateway` as the only spawn path for shell and PTY; PTY remains
  interactive while confined; unified budget/cancellation/revocation; audit records.
- **Risks:** PTY confinement can break interactive tooling (prompt, resize, signals); performance of
  per-execution profile/container setup.
- **Acceptance:** CV-01/CV-02 pass; PTY and shell live tests show OS denial outside the project; no
  direct `spawn`/`node-pty` call remains; cancel/revoke stop writes within the documented bound.
- **Tests:** FS, PS and CR matrices for shell and PTY on Windows and macOS.

## OB-40U — MCP, plugin, custom CLI and background isolation

- **Dependencies:** OB-40T.
- **Deliverables:** every remaining agent-controlled kind routed through the gateway; MCP env
  allowlist becomes the gateway environment source; plugin hooks that spawn use the gateway; trusted
  application services moved behind an import boundary.
- **Risks:** MCP servers commonly need network and profile caches; plugins may assume full filesystem
  access; long-lived servers complicate revocation.
- **Acceptance:** CV-01…CV-05 pass; no agent-reachable unconfined spawn; each kind has an audit record
  and a refusal path.
- **Tests:** per-kind live tests (filesystem denial, network denial, cancel, revoke) on both platforms;
  architecture test for banned imports/spawns.

## OB-40V — Network policy enforcement

- **Dependencies:** OB-40T (need execution identity attribution); macOS side also needs a Network
  Extension system extension.
- **Deliverables:** Windows WFP filters per AppContainer SID; macOS Network Extension content filter;
  destination policy wired from `network/policy.ts`; DNS/IP checks; per-connection audit.
- **Risks:** WFP rule lifecycle and cleanup; system-extension approval and notarization; proxy/TLS
  interception avoided deliberately; per-connection attribution mistakes.
- **Acceptance:** NW-01…NW-07 pass with OS/filter evidence; raw sockets cannot bypass; `network.allow`
  is either enforced end-to-end or refused as `unavailable`.
- **Tests:** NW matrix on both platforms, including a non-allowlisted host and a mixed-resolution name.

## OB-40W — Startup verification and cleanup

- **Dependencies:** OB-40R (macOS driver) and OB-40S/T for the execution paths to gate.
- **Deliverables:** startup verification, readiness states surfaced to the execution system and UI,
  verification cache keyed by artifact/OS identity, stale profile/ACL/temp cleanup, failure reporting.
- **Risks:** startup latency; false `unavailable` states blocking users; cache invalidation after
  updates; cleanup of another running instance's state.
- **Acceptance:** SV-01…SV-07 and PK-01…PK-04 pass; a broken or unsigned launcher refuses every agent
  execution with a named reason; cleanup never removes live execution state.
- **Tests:** SV/PK matrices on both platforms; fault injection (delete manifest, corrupt hash, kill
  launcher mid-run) followed by restart.

## OB-40X — Default-on enforcement and release validation

- **Dependencies:** all of the above.
- **Deliverables:** default policy = project read-only + network deny; removal of the ordinary shell
  path; suite converted to default-on expectations; documentation of verified/unavailable/unsupported
  per platform; release evidence bundle.
- **Risks:** product regressions for workflows that need project write or network; unsupported
  platforms (Linux) must fail closed with a clear message; performance on first command.
- **Acceptance:** CV-03/CV-04/CV-05 pass; full matrix green on Windows 11 and supported macOS; no
  unconfined agent process reachable; signed/notarized artifacts; audit completeness; release criteria
  in `05-plan-risks-and-release.md` §4 all satisfied.
- **Tests:** complete matrix, plus an end-to-end "clean machine" install and first-run test on both
  platforms.

## Outstanding decisions that gate the sequence

1. Per-platform budget contract (active-process limit and tree memory on macOS) — needed by OB-40R.
2. Whether `network.allow` is in v1.0 at all — gates OB-40V scope and the UI.
3. macOS shipping mechanism: Seatbelt now, or Virtualization.framework for v1.0.
4. Audit retention/location.
5. Plugin extra-grant flow (interactive grant scoping and revocation).

## Status

OB-40 remains **incomplete and not release ready**. No default has changed, no runtime code was
modified by this package, and the macOS mechanism is **NOT VERIFIED** on real hardware.
