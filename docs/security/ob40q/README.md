# OB-40Q: cross-platform sandbox architecture

Architecture and planning only. **No runtime code, defaults, or policies were changed**, and nothing
here is claimed as implemented or enforced. Base: `origin/main` at `decd2286`; audit input:
`ea45d436` (OB-40P). Branch: `feature/OB-40Q-cross-platform-sandbox`.

## Approved product decisions this design must satisfy

1. v1.0 targets Windows and macOS; Linux confinement is deferred.
2. Agent-controlled execution is confined by default.
3. Missing or unverified isolation fails closed; no silent direct-spawn fallback.
4. Project filesystem access is least privilege; read-only is the default.
5. Write and delete require enforceable controls; network is denied by default and only enabled with
   verified enforcement.
6. PTY, MCP stdio, plugins, and custom CLIs must not bypass sandbox requirements.
7. Every security decision is auditable.

## Design in one paragraph

One `SandboxDriver` contract, two implementations (Windows AppContainer, macOS Seatbelt launcher),
one `ExecutionGateway` that every agent-controlled process must pass through, one startup readiness
gate, and one audit record per execution. The gateway derives a `SandboxRequest` from the project's
policy revision and the process kind, asks the driver to verify itself, and either spawns confined or
refuses. Trusted application services (update checks, keystore helpers, telemetry) use a separate
`TrustedProcess` path that agent tool code cannot reach. Network is a capability the driver must
enforce, not an application-level check: when the platform cannot enforce the requested network
policy, the execution is refused.

## Deliverables

| # | Deliverable | Where |
|---|---|---|
| 1 | Existing architecture findings | [01-findings-and-inventory.md](./01-findings-and-inventory.md) |
| 2 | Execution-surface inventory | [01-findings-and-inventory.md](./01-findings-and-inventory.md) |
| 3 | Cross-platform sandbox architecture | [02-architecture.md](./02-architecture.md) |
| 4 | SandboxDriver interface specification | [02-architecture.md](./02-architecture.md) |
| 5 | Windows compatibility design | [03-platforms.md](./03-platforms.md) |
| 6 | macOS isolation recommendation | [03-platforms.md](./03-platforms.md) |
| 7 | Network security design | [02-architecture.md](./02-architecture.md) |
| 8 | Process execution gateway | [02-architecture.md](./02-architecture.md) |
| 9 | Startup verification design | [02-architecture.md](./02-architecture.md) |
| 10 | Security test matrix | [04-test-matrix.md](./04-test-matrix.md) |
| 11 | Dependency graph | [01-findings-and-inventory.md](./01-findings-and-inventory.md) |
| 12 | OB-40R…OB-40X implementation plan | [05-plan-risks-and-release.md](./05-plan-risks-and-release.md) |
| 13 | Risks and unresolved decisions | [05-plan-risks-and-release.md](./05-plan-risks-and-release.md) |
| 14 | Production release acceptance criteria | [05-plan-risks-and-release.md](./05-plan-risks-and-release.md) |

## What this document set does not do

- It does not claim macOS confinement is available today; the recommendation is a *candidate*
  architecture with stated deprecation and entitlement risk.
- It does not claim network destination enforcement exists on either platform; today the Windows
  container simply has no network.
- It does not flip the default. The default stays opt-in until OB-40X's gates pass, because flipping
  it earlier would either disable shell on macOS (no driver) or silently run unconfined.
