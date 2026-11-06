# OB-40U: secure MCP, plugin, custom CLI and subagent execution

Status: **PARTIAL / BLOCKED.** Audit complete, admission API and spawn inventory guard added, **no
external surface routed yet**. macOS **NOT RUN**. Nothing merged.

Branch: `feature/OB-40U-secure-external-execution`, cut from `origin/main` = `5a8bdd20`.

## 1. Git baseline

| Check | Result |
|---|---|
| `main` / `origin/main` | `5a8bdd20` — identical before and after |
| Branch | created from `origin/main` |
| Unmerged predecessors | OB-40S-03 `708278de`, OB-40R-VM `f0694716`, OB-40T `6563c2ec` — none merged, none a dependency |
| Untracked work preserved | two OB-40Q docs and two analysis docs, untouched |
| Reset / clean / rebase / force-push | none |

## 2. Execution surface inventory

`bun run test/no-direct-spawn.test.ts` now enforces this list: 22 files in `packages/core/src`
match a spawn pattern (17 actual spawn calls). Classification is a review claim, not an exemption.

| File | Classification | Note |
|---|---|---|
| `cli-agent.ts` | agent-controlled | provider CLI, approved executable, agent-influenced prompt |
| `job.ts` | agent-controlled | background job runner |
| `mcp/index.ts` | agent-controlled | starts stdio servers |
| `mcp/stdio.ts` | agent-controlled | MCP stdio transport (`Environment` spawner) |
| `persistent-pty/daemon.ts` | agent-controlled | persistent terminal daemon |
| `plugin.ts` | agent-controlled | plugin process host |
| `pty/pty.node.ts` | agent-controlled | node-pty backend |
| `session/task-scheduler.ts` | agent-controlled | scheduled agent task |
| `shell.ts` | agent-controlled | ShellTool, already admitted by `SandboxGateway.shell` |
| `cli.ts` | trusted internal | validated CLI execution used by `cli-agent` |
| `credential/keystore.ts` | trusted internal | OS keychain helper |
| `extension-repository/git.ts` | trusted internal | clone of a reviewed repository URL |
| `filesystem/windows-driver.ts` | trusted internal | launcher verification self-test |
| `memory/capture-cli.ts` | trusted internal | memory capture helper |
| `ripgrep.ts`, `ripgrep/archive.ts` | trusted internal | search backends |
| `session/run-coordinator.ts` | trusted internal | resumes a stored execution, not a command |
| `shell/sandbox.ts` | trusted internal | launcher transport; runs no command itself |
| `state.ts` | trusted internal | state store helper |
| `environment/exec-defaults.ts`, `integration.ts`, `workspace.ts` | **unknown** | not yet classified; listed so the guard cannot hide them |

Outside `packages/core/src`, audited but not guarded by the test: `packages/server/src/process.ts`
(server lifecycle, trusted internal), `packages/gui-extensions/src/{ssh,wsl}/*` (user transports;
`wsl/runtime.ts` and `wsl/sidecar.ts` run user commands and are **unknown, needs classification**).
The 9 agent-controlled sites above are the surfaces this package was meant to route; none of them
is routed yet.

## 3. Files changed

| File | Change |
|---|---|
| `packages/core/src/sandbox/gateway.ts` | Adds `Surface`, `ExternalInput`, `ExternalAdmission` and `external(...)`: one-shot surfaces are routed to the confined launcher, long-running surfaces are refused unless a driver reports `streaming` |
| `packages/core/src/filesystem/isolation.ts` | `Capabilities` gains `terminal` and `streaming`, so a driver cannot imply PTY or long-running support it does not have |
| `packages/core/src/filesystem/windows-driver.ts` | Reports `terminal: false`, `streaming: false` |
| `packages/core/test/sandbox-gateway.test.ts` | 12 cases: shell admission, terminal admission, external admission |
| `packages/core/test/no-direct-spawn.test.ts` | Spawn-inventory guard over `packages/core/src`: an unclassified spawn site fails, a stale entry fails |

## 4. ExecutionGateway integration details

`SandboxGateway` now answers for three shapes of process: `shell` (policy, driver status, working
directory → confined plan / ordinary / refusal), `terminal` (needs a driver-hosted PTY), and
`external` (one-shot → command launcher; long-running → driver-hosted session, refused otherwise).
Each answer is a decision, never a spawn: the caller still executes through `SandboxShell` and the
verified launcher, so a refusal has no path to an unconfined run.

What the gateway does **not** yet do, and the package requires before completion: agent identity,
capability authorization per surface, credential handling, network policy and audit events. Those
belong to the callers this package did not migrate.

## 5. MCP results

**Audited, not routed.** `mcp/stdio.ts` spawns a configured server through the `Environment`
spawner with a merged environment; the transport is long-running JSON-RPC, which the one-shot
launcher cannot host. `external({ surface: "mcp-stdio", lifetime: "long-running" })` therefore
returns a refusal naming the surface. MCP is **unconfined today** and the gate is not called from
the transport. Remote MCP over HTTP stays a separate network/credential question and is not
addressed here.

## 6. UTCP results

**Audited, not routed.** Local UTCP adapters that bind to an executable are agent-controlled; they
fall under the same long-running/one-shot split. No adapter was migrated, and no HTTP/API adapter
gained a process sandbox claim it cannot keep.

## 7. Plugin results

**Audited, not routed.** `plugin.ts` hosts plugin processes; the plugin host also opens persistent
terminals through `PersistentPty`. Both remain unconfined; `external({ surface: "plugin" })` refuses
a long-running plugin process until a driver reports `streaming`.

## 8. Custom CLI results

**Audited, not routed.** `cli.ts`/`cli-agent.ts` execute an approved executable with a sanitized,
allowlisted environment and an approval policy — but on the host, inside no sandbox. One-shot
admission is available (`external({ surface: "custom-cli", lifetime: "one-shot" })` → `command`);
the migration of `Cli.execution` onto the launcher is the next step, and it needs project/session
context that the CLI layer does not currently carry.

## 9. Subagent results

**Not implemented.** Subagent capability inheritance (child ≤ parent, elevation required otherwise)
is governed by the existing permission layer and was not changed; there is no new execution path and
no new bypass, but no subagent-specific admission exists either. Cancellation propagation is the
existing session execution path.

## 10. Background execution results

**Audited, not routed.** `job.ts` and `session/task-scheduler.ts` start background work directly.
Nothing persists process identifiers for revalidation after restart, so the package's "revalidate
permissions before restart, terminate revoked workloads, prevent orphans" requirement is **not met**.
`external({ surface: "background-job", lifetime: "long-running" })` refuses until a driver reports
`streaming`.

## 11. Windows security tests

| Check | Result |
|---|---|
| Gateway admission (shell/terminal/external) | 12 pass |
| Spawn inventory guard | 2 pass |
| Sandbox/driver/request/budget suites | 47 pass (real AppContainer allow/deny self-test) |
| Confined shell, read-only denial, outside-root, junction, unapproved executable | unchanged from OB-40T (pre-existing fixtures) |
| MCP stdio / plugin / CLI / job confined execution | **NOT RUN** — none is routed |

## 12. macOS security tests

**NOT RUN.** No verified macOS driver, no macOS hardware, and the OB-40R-VM helper has never been
compiled. No macOS claim of any kind is made.

## 13. Compatibility regressions

Shell/session suites: **102 pass, 12 fail**, the same 12 that fail on unmodified `origin/main` on
this host (ShellTool line limits, PowerShell-native cases, Session.shell timing). No MCP, plugin,
UTCP, CLI or agent test was touched or newly broken; no surface was migrated, so no compatibility
regression was introduced by this package. Those 12 are recorded as a pre-existing limitation, not
as passes.

## 14. Remaining blockers

1. **No driver hosts a long-running process** — MCP stdio, plugins, background jobs and terminals all
   need a launcher mode that keeps a process alive and bidirectional inside the confinement. Until
   then the only honest options are "unconfined" (today) or "refused" (not enabled).
2. **Callers cannot be gated without context** — `Pty`, MCP transport, plugin host and `Cli` have no
   project/session/policy access, so the gate cannot be wired without threading that context through.
3. **Background restoration** — no persisted execution metadata, no restart revalidation.
4. **Subagent inheritance** — not implemented as an admission rule.
5. **Three unclassified core spawn sites** and the WSL/SSH transports still need review.
6. **macOS** — no driver, no evidence.

## 15. Commit hashes

One commit on this branch (see §16).

## 16. PR and merge status

Pushed to `origin/feature/OB-40U-secure-external-execution`. **Not merged**: the completion rule
requires every agent-controlled surface routed through verified enforcement on both platforms. No PR
opened — `gh` is unavailable here; the compare link is in the push output.

## 17. OB-40U completion assessment

**INCOMPLETE.** No external surface is routed yet; MCP, plugins, custom CLI and background jobs
still execute unconfined, and macOS is not verified. What landed is the admission API those
migrations will call, honest capability reporting that no longer lets a driver imply PTY or
streaming support, and a guard that fails the build when a new process-spawn site appears without a
classification. OB-40 and Phase 1 remain incomplete.
