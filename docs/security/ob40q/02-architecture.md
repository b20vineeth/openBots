# 02 — Cross-platform sandbox architecture

## 1. Layers

```
 agent tool / plugin / MCP / PTY / background worker
                     │  ExecutionRequest (no roots, no grants supplied by caller)
                     ▼
            ExecutionGateway  ── audit record ──► append-only audit store
                     │
      policy revision + process kind
                     ▼
             SandboxDriver (platform)
   probe → verify → prepare → spawn → status/revoke → cleanup
                     │
     Windows: AppContainer launcher     macOS: Seatbelt launcher
```

Four rules make the architecture enforceable rather than advisory:

1. **No caller-supplied grants.** The gateway derives roots and capabilities from the stored policy
   revision and the process kind. A tool names *what it wants to run*, never *what it may reach*.
2. **One spawn boundary.** Agent-controlled code may not call `spawn`, `Bun.spawn`, `node-pty`, or a
   transport's spawner directly. An architecture test enforces this (see test matrix, T-ARCH).
3. **Capabilities are tri-state.** `verified` (live-tested on this machine), `unavailable` (not
   provided by this build), `unsupported` (platform cannot provide it). No code may treat
   `unavailable` as allowed.
4. **Refusal is a normal outcome.** Every failure mode maps to a typed refusal with a reason code that
   reaches the audit trail and the user, and none of them falls back to an unconfined spawn.

## 2. SandboxDriver interface specification

```ts
type CapabilityName =
  | "filesystem.read" | "filesystem.write" | "filesystem.delete"
  | "process.create" | "process.treeTerminate"
  | "memory.limit" | "process.countLimit" | "cpu.rate"
  | "timeout" | "cancellation"
  | "network.deny" | "network.destinationFilter"
  | "environment.filter" | "audit.correlation"

type CapabilityState =
  | { state: "verified"; evidence: string; testedAt: number }
  | { state: "unavailable"; reason: string }
  | { state: "unsupported"; reason: string }

interface SandboxDriver {
  readonly platform: "win32" | "darwin"
  /** What this build can do. Never reports verified before verify() succeeds. */
  probe(): readonly CapabilityReport[]          // per capability, CapabilityState
  /** Integrity + live confinement test. Idempotent, cached by artifact identity. */
  verify(input: VerifyInput): Promise<VerifyResult>
  /** Validate a request against the verified capability set. Pure. */
  prepare(input: PrepareInput): PrepareResult    // { ok: true, plan } | { ok: false, refuse }
  /** Spawn confined. Never falls back. */
  spawn(plan: SandboxPlan): Promise<SandboxHandle>
  /** Terminate the execution's whole tree; idempotent. */
  terminate(handle: SandboxHandle, reason: TerminationReason): Promise<TerminationResult>
  /** Remove profiles, ACLs, temp trees; safe after a crash. */
  cleanup(executionID: string): Promise<CleanupResult>
}

interface SandboxPlan {
  executionID: string
  correlationID: string
  projectID: string
  policyRevision: number
  executable: string
  args: readonly string[]
  cwd: string
  environment: Readonly<Record<string, string>>
  roots: readonly { path: string; mode: "read-only" | "read-write" }[]
  tempRoot: string
  outputSink: { root: string; file: string }
  cancelFile: string
  budgets: { runtimeMs: number; outputBytes: number; memoryBytes?: number; processes?: number }
  network: { mode: "deny" } | { mode: "allow"; destinations: readonly string[] }
  capabilities: readonly CapabilityName[]
}
```

`VerifyResult` carries: driver version, protocol version, artifact hash, OS build, every capability
state, and the live-test evidence (allowed read, allowed write in temp, denied read outside root,
denied network, denied child escape). `prepare` returns a refusal naming the first unmet requirement,
so the audit record explains *why* rather than just "denied".

### Lifecycle invariants

- `verify` before `spawn`; a spawn whose driver is not verified is refused by the gateway, not by the
  driver (defence in depth: both check).
- `prepare` is pure and revision-bound; a policy change between prepare and spawn is detected by
  comparing revisions inside the launcher's request and the gateway's pre-spawn re-read.
- `terminate` is safe at any point, including before the child starts (it must still clean the plan).
- `cleanup` is idempotent and runs on process start for stale execution IDs.

## 3. Execution gateway

```ts
interface ExecutionRequest {
  kind: "shell" | "pty" | "mcp" | "plugin" | "cli" | "background"
  projectID: string
  sessionID: string
  executable: string
  args: readonly string[]
  cwd: string
  environment?: Readonly<Record<string, string>>   // explicit values only
  budget?: Partial<Budget>
  // no roots, no capabilities, no network mode: those come from policy
}

interface Gateway {
  execute(request: ExecutionRequest): Effect<SandboxHandle, Refusal>
}
```

Per-kind policy mapping (defaults, all revision-bound):

| Kind | Roots | Budget | Interactive | Notes |
|---|---|---|---|---|
| shell | project (read-only by default) | `shell` | no | existing Shell path migrates onto the gateway |
| pty | project (read-only by default; write needs approval) | `pty` | yes | PTY must still create a confined process; the terminal UI is unchanged |
| mcp | project read-only + tool config dir (read-only) | `mcp` | long-lived | a server needing write gets an explicit grant; network denied unless driver enforces |
| plugin | project read-only; plugin dir read-only | `cli` | no | plugin hooks that spawn must be gateway calls |
| cli | project read-only + executable dir read-only | `cli` | no | same allowlist mechanism as shell |
| background | project read-only | `tool` | no | long jobs keep cancellation/revocation |

Trusted application services are not expressible here: `TrustedProcess` lives in a separate module
(`core/src/trusted/process.ts`) that no agent tool or plugin module may import, enforced by the same
architecture test.

## 4. Startup verification design

States: `verifying → ready | degraded | unavailable`.

1. Runs once during application startup, before any session can create an execution.
2. Checks: launcher exists; manifest exists and parses; SHA-256 matches; manifest version/protocol are
   within the supported window; OS build is in the supported range; required OS capability is present
   (AppContainer APIs on Windows, Seatbelt on macOS).
3. Live test in a throwaway directory: allowed read succeeds; allowed write succeeds; read of a
   protected file fails; network connect fails when network is denied; a spawned grandchild is still
   confined; the execution's tree is terminated by cancel. Each result is recorded as evidence.
4. Result is cached by `(artifactHash, driverVersion, protocolVersion, osBuild)` and invalidated when
   any of them changes, or when the app updates.
5. `ready` exposes driver, version, capability table, verifiedAt. `degraded` means some non-required
   capability is unavailable (for example `network.destinationFilter`), and the gateway refuses only
   executions that need it. `unavailable` refuses all agent-controlled execution.
6. Failure is surfaced in the UI as an explicit state with a reason, not as a generic tool error.
7. Stale cleanup runs after verification: profiles/ACLs/temp trees for execution IDs with no live
   process are removed; failures are logged, never fatal.

## 5. Network security design

Principle: a network mode is only offered when the driver can enforce it. Application-level URL checks
are necessary but never sufficient, because a confined process can open a raw socket.

| Platform | Deny (default) | Destination allow-list |
|---|---|---|
| Windows | AppContainer is created without the `internetClient` capability, so the container has no network by design; a network-denial test has **not** been run yet | **not implemented**: requires per-profile WFP filters; until then `network.allow` is refused as `unavailable` |
| macOS | Seatbelt `(deny network*)` in the profile | **not implemented**: Seatbelt can allow/deny network and localhost, not arbitrary host/IP sets; a Network Extension content filter is required for destination policy |

Rules:

- `network: "deny"` is the only mode implemented for v1.0. Any request for `network.allow` fails
  closed with `network.destinationFilter unavailable`.
- When a destination filter is implemented, it must be OS-enforced (WFP on Windows, Network Extension
  on macOS), attributed to the execution's process identity, and audited per connection.
- DNS is part of the policy: resolved addresses are checked, and a name resolving to a mix of public
  and private addresses is refused. The existing `network/policy.ts` logic is the policy model; it
  becomes the input to the OS filter rather than the enforcement point.
- Credentials never enter the child environment by inheritance; explicit values are the only path
  (existing `ProcessEnvironment.forChild` behaviour becomes the gateway's only environment source).
- Every grant of network access is a policy revision bump, so existing executions are terminated by
  revocation and cannot keep the old reach.

## 6. Audit model

One append-only record per execution, written before spawn and updated on termination:

```
executionID, correlationID, projectID, sessionID, kind,
policyRevision, decision (allow|deny), reasonCode,
driver, driverVersion, protocolVersion, verifiedAt,
roots (path + mode), capabilities, networkMode,
budget, pid, startedAt, endedAt, exitCode, terminationReason,
osDenials (count/shape, not command text), outputBytes
```

Command text and arguments are not stored in the security audit (they may contain secrets); the tool
call already records them under the user's normal transcript retention. Denials are counted and
classified from the launcher result and exit status, so an attempted escape is visible as an OS denial
rather than silently swallowed.
