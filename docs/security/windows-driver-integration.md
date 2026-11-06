# Windows sandbox driver integration

Branch `feature/OB-40-agent-security-sandbox`. This document covers the central driver only;
no shell, PTY, MCP, CLI, or plugin path is routed through it yet.

## Architecture

- `packages/core/src/filesystem/windows-driver.ts` verifies the packaged launcher and caches
  a successful result. Verification is the only source of `enforced: true`.
- `packages/core/src/filesystem/isolation.ts` reports the driver from that verification.
  Before verification, on non-Windows platforms, or after a failure it reports
  `enforced: false` with a reason.
- `packages/core/src/process/budget.ts` accepts `isolation: "required"` only when the status
  is enforced and the requested capabilities are present.
- `packages/core/native/windows-sandbox/launcher.cs` is the AppContainer launcher
  (protocol v1).

## Verification steps

1. Locate the launcher (explicit path, `OPENBOTS_SANDBOX_LAUNCHER`, packaged location beside
   the executable, then the workspace build).
2. Read `<launcher>.manifest.json`, written at build time, and require `sha256`,
   `version`, and `protocolVersion`.
3. Hash the executable and compare with the manifest. A hash the launcher reports about
   itself is never trusted.
4. Reject protocol versions other than 1.
5. Run a self-test job in a fresh temporary tree: read an authorized file (must equal
   `ALLOWED_MARKER`) and read a protected file (must contain `denied`), with a 20 s bound.
6. Require `status: "ok"`, `driver: "windows-appcontainer"`, `confinementVerified: true`,
   and job accounting in the response.

Any failure returns `enforced: false` with reasons such as `launcher_missing`,
`manifest_missing`, `manifest_invalid`, `hash_mismatch`, `protocol_unsupported`,
`self_test_deny_failed`, or `self_test_error_*`.

## Cache

Successful verification is cached against launcher path, SHA-256, version, protocol version,
and a policy key. Replacing the binary, editing the manifest, changing the policy key, or
`reset()` invalidates it. A cached success never overrides a failed runtime check: the
self-test itself runs before caching, and `reset()` is called on failure paths.

## Capability matrix

| Capability | Reported | Evidence |
|---|---|---|
| filesystem | yes | allow/deny self-test and acceptance suite |
| memoryLimit | yes | 64 MB limit killed an allocating workload at 63 MB peak |
| activeProcessLimit | yes | over-limit creation denied with 1816 (`ERROR_NOT_ENOUGH_QUOTA`) |
| timeout | yes | exit 124 on wall clock |
| cancellation | yes | exit 125 on cancel file |
| treeTermination | yes | job termination; no surviving descendants observed |
| cpuRate | no | not implemented |
| networkDestination | no | AppContainer offers no destination allowlist |

`ProcessBudget` denies `isolation_capability_missing` when a caller requires a capability the
driver reports as unavailable, so CPU-rate or destination-specific network requirements fail
closed rather than being approximated.

## ACL grant lifecycle

Each execution now gets its own AppContainer profile (`OpenBots.Job.<hash(projectId:executionId)>`),
which is deleted when the job finishes. Because the SID is destroyed, ACL entries added for
that execution cannot be used by a later job, so a reused project cannot inherit earlier
access. Grants are still additive on disk until the profile is deleted; profile deletion is
attempted on every exit path and failures are ignored rather than reported.

## Trusted caller boundary

The launcher trusts stdin. That is not authentication: any same-user process that can execute
the launcher can request a job. What it cannot do is escalate — it can only grant the
container access to paths it already controls, never gain the caller's authority, and the
launcher refuses anything other than `isolation: "required"`. The integration path therefore
must derive grants from an approved policy decision, and the driver report must be consulted
before any spawn. A privileged or cross-user broker is still required for a real trust
boundary.

## Packaging

- Development build: `packages/core/native/windows-sandbox/bin/openbots-sandbox.exe` plus its
  `.manifest.json` (both ignored by git; rebuild and regenerate the manifest after changes).
- Packaged location: beside the application executable (`openbots-sandbox.exe`).
- The manifest is the trusted artifact record and must ship in the package; regenerating it
  from the shipped binary would defeat the hash check.
- No signing identity is configured, so signed-release readiness is not claimed. Windows
  `bin/` artifacts are unsigned and would trigger SmartScreen in distribution.
- Upgrade behaviour: any binary change without a matching manifest fails closed until both are
  shipped together.

## Not covered

Shell, PTY, MCP, CLI, and plugin execution are not routed through the driver. macOS is
unsupported. A cross-user broker, code signing, and installer integration are outstanding.

## Update: policy driver wiring, request bridge, revocation proof

`SandboxDriver.probe()` no longer answers "unavailable" unconditionally. It reports
`filesystem` and `process` as supported only when `FilesystemIsolation` has a verified
driver, so policy's `isolation_unsupported` refusal for a read-only shell lifts exactly
when confinement is verified. Network stays unavailable because AppContainer has no
destination allowlist.

`packages/core/src/process/sandbox-request.ts` turns an allowed sandbox decision into one
launcher request. The authorized roots and the capability set come from the policy side;
the tool supplies only the executable, arguments, working directory, and temp directory.
It refuses a read-write root without `filesystem.write`, an execution capability the
policy did not approve, relative paths, empty root lists, reserved or secret-shaped
environment names, malformed identifiers, and quoted arguments.

Revocation, measured with the canonical launcher:

1. project A with roots `[alpha, beta]` read `beta` (`MARKER_B`), proving the grant.
2. project A with roots `[alpha]` was denied `beta` (`Access is denied.`), proving the
   earlier grant did not survive the profile's deletion.
3. project B with roots `[beta]` was denied `alpha` in the same concurrent run.
4. the parent still reads both markers, so no host ACL was widened.
