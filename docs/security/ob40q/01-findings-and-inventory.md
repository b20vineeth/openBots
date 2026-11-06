# 01 — Existing architecture findings, execution inventory, dependency graph

Evidence base: source at `decd2286`. Nothing in this document is inferred from tool names alone; each
row names the file and function that creates or authorizes the process.

## 1. Components that exist today

| Component | Location | What it actually guarantees |
|---|---|---|
| `SandboxService` | `packages/core/src/sandbox/service.ts` | Stored policy per project, capability evaluation, session elevations, revocation; terminates live executions on revoke/policy change |
| `SandboxPolicy` | `packages/core/src/sandbox/policy.ts` | Mode precedence (read-only denials are mandatory), capability resolution, fallback to read-only on unreadable rows |
| `SandboxLaunch` | `packages/core/src/sandbox/launch.ts` | Pure plan: policy + project directory → `sandbox` / `deny` / `ordinary`; roots never come from the command |
| `FilesystemIsolation` | `packages/core/src/filesystem/isolation.ts` | `probe()` (never claims enforcement before verification), `verify()`, `require` |
| `WindowsSandboxDriver` | `packages/core/src/filesystem/windows-driver.ts` | Manifest hash, protocol 2, live self-test, cached verification keyed by artifact |
| AppContainer launcher | `packages/core/native/windows-sandbox/launcher.cs` | Per-execution AppContainer profile, ACL grants, Job Object (kill-on-close, memory, process count), timeout, cancel file, output sink, JSON result; ACL grants serialized by named mutex |
| `SandboxRequest` | `packages/core/src/process/sandbox-request.ts` | Protocol v2 request construction and validation; sink must be inside the app output root, cancel file inside the session temp tree |
| `ProcessBudget` | `packages/core/src/process/budget.ts` | Per-category budgets; `isolation: "required"` denies when the driver lacks the required capability |
| `ProcessEnvironment` | `packages/core/src/process/environment.ts` | Runtime allowlist for children; secret-shaped inherited names/values withheld |
| `Shell` sandbox branch | `packages/core/src/shell.ts` (`planFor`, `startSandboxed`) | Verifies driver, builds request, streams output, maps exit/timeout/cancel, registers for revocation |

### Gaps in the existing components

- `probe()` returns `enforced: false` on macOS and Linux; there is no non-Windows driver at all.
- Capabilities are booleans, not tri-state: a platform either has a verified driver or none. There is
  no way to express "supported by this OS but not implemented by this build" per capability.
- The sandbox plan is `ordinary` unless a project policy owns shell, so agent shell is unrestricted by
  default (OB-40P's finding, unchanged).
- No startup verification: `verify()` runs on the first sandboxed command.
- Network is not modelled as a driver capability; the container just has no network token. There is no
  WFP/firewall control, so "network allowed" cannot be expressed safely on Windows.
- No gateway: PTY, MCP, plugins and background workers each call a spawner directly.

## 2. Execution-surface inventory

"Authorization today" is the check that runs before the process starts. None of these paths except
the shell sandbox branch consult `SandboxService`.

| # | Surface | Entry point | Identity | Filesystem | Network | Env/credentials | Authorization today |
|---|---|---|---|---|---|---|---|
| 1 | ShellTool | `shell.ts` → `Shell.create`, `startSandboxed` | user | project root when policy owns shell; whole profile otherwise | none when confined; unrestricted otherwise | reserved/secret-name filter | `sandbox.evaluate` + policy revision, **only when policy owns shell** |
| 2 | Terminal / PTY | `pty.ts:184`; `pty/pty.bun.ts`, `pty/pty.node.ts`, `pty/pty.workerd.ts` | user | whole profile | unrestricted | full `process.env` + caller overrides | tool permission only |
| 3 | Persistent PTY daemon | `persistent-pty/daemon.ts:234` | user | whole profile | unrestricted | inherited | none beyond tool permission |
| 4 | MCP stdio servers | `mcp/stdio.ts:86` via `environment.spawner` | user | whole profile | unrestricted | `ProcessEnvironment.forChild` allowlist | tool/config activation only |
| 5 | Plugin execution | `environment/exec-defaults.ts:87`, `workspace.ts:295` | user | whole profile | unrestricted | allowlist for explicit values | none |
| 6 | Custom CLI tools | same as plugins (`Environment` service) | user | whole profile | unrestricted | allowlist | none |
| 7 | Background workers | `integration.ts:663`, `session/task-scheduler.ts` (spawn callback) | user | whole profile | unrestricted | inherited | none |
| 8 | Ripgrep / archive | `ripgrep.ts:127`, `ripgrep/archive.ts` | user | read access to search roots | none | none | path checks in tool layer |
| 9 | Git helpers | `extension-repository/git.ts:80` | user | repo + user git config | git remotes | git credential helper | none |
| 10 | Credential keystore helper | `credential/keystore.ts:65` | user | OS keystore only | none | the secret being stored | OS keystore ACLs |
| 11 | Subagents | reuse the tool registry of the parent session | user | inherits parent tools | inherits | inherits | same as the tool they call |
| 12 | Browser automation | external MCP/plugin; no spawn in `packages/core` | browser process | browser profile | browser policy | browser cookies | none from this build |
| 13 | Trusted app services | updater, telemetry, provider clients | app | app resources | app policy | app secrets | **must not be routed through the gateway** |

Network-only integrations (rows 8, 9 partly, 10, 12) do not create a process boundary suitable for
AppContainer/Seatbelt. Their control is the destination policy in `packages/core/src/network/`, which
today applies to first-party fetch paths only.

## 3. Existing authorization flow (shell)

```
tool call
  → Permission.Service (tool-level ask/allow/deny)
  → Shell.create(before hook)
      → SandboxService.get(projectID)            policy + revision
      → SandboxLaunch.owns(policy)               false today unless explicit
      → FilesystemIsolation.verify()             lazy, first command
      → SandboxLaunch.plan()                     roots, capabilities, deny reasons
      → SandboxService.evaluate()                policy floor, elevations, revocation
      → ProcessBudget.validate(required)         driver capability check
      → SandboxRequest.build(protocol 2)         validation
      → launcher (AppContainer, Job Object)
```

Fail-closed points that already work: unverified driver, denied capability, unsupported write/delete
split, working directory outside project, budget capability missing, launcher protocol/hash mismatch.
Missing point: **the `owns()` gate**, which is the default-on decision deferred to OB-40X.

## 4. Dependency graph

```
schema/sandbox.ts ──► sandbox/policy.ts ──► sandbox/service.ts ──► shell.ts
        │                    │                    │                  │
        │                    └──► sandbox/launch.ts ─────────────────┤
        │                                                           │
process/budget.ts ──► filesystem/isolation.ts ──► filesystem/windows-driver.ts
        │                       │                          │
        │                       └──► (future) macos/sandbox-launcher
        │                                                  │
process/environment.ts ──► process/sandbox-request.ts ──► shell/sandbox.ts ──► launcher.cs
        │
network/policy.ts ──► network/service.ts        (not yet a driver capability)
```

Runtime direction (per repository rules): Schema → Core/Protocol → Server. A future
`ExecutionGateway` belongs in Core; drivers are Core internals; the public Protocol only ever carries
decisions and audit records, never grants.

### Trusted vs agent-controlled

- **Agent-controlled**: anything a model can cause to run, including tool calls, MCP servers the model
  enables, plugin hooks, and subagent tool calls. Must go through the gateway.
- **Trusted application services**: the updater, crash reporter, keystore helper, and provider SDK
  clients. They run with app authority and must be unreachable from tool/plugin code. The gateway must
  not offer a "trusted" flag to callers; trusted spawning lives in a separate module with its own
  import boundary.
