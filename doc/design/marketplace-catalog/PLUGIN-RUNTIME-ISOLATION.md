# Plugin runtime isolation

Status: **not implemented.** External plugin code does not run at all in this build. This document
describes the boundary that exists today, the seam MP-WP05 must fill, and what a reviewer may and may
not conclude from the current tests.

## 1. What executes where

| Code | Process | Trust |
| --- | --- | --- |
| Built-in plugins (`tool.*`, `PluginInternal`) | server process | trusted application code |
| SDK / instance plugins | server process | provided by the host that embeds the server |
| External package or folder | **refused** | needs an approval record *and* an isolating runtime |
| Shell commands | confined launcher, when one is verified | `SandboxGateway.shell` |
| Scripts, MCP stdio, UTCP, background jobs | same admission rules as the surface | `SandboxGateway` |

There is no in-process host for third-party code left enabled. `PluginSupervisor` refuses an external
target before `PluginModule.load` imports it, so module-scope code never runs.

## 2. Trust classification

`PluginSupervisor` classifies every generation it is asked to activate:

- **trusted** — built-in, SDK and instance plugins. They carry no `source`; the process itself
  supplied them, and a manifest cannot claim this state.
- **authorized** — an external package or folder whose target has a `consumed` `ExtensionApproval`
  record (`kind = plugin`). Approval says the code may exist at this path; it does not say the host
  can run it safely.
- **unapproved** — external and without a record. Reported as `failed` with the approval instruction.
- **unhostable** — authorized, but no verified driver can host its process (see §3). Reported as
  `failed` with the driver's refusal message.

Approval is checked first, so an unapproved plugin is never described as merely lacking a runtime.
Revocation today means deleting or denying the record and re-activating; continuous revocation while a
runtime is live needs the broker (§5).

## 3. Isolation seam

The repository already has the pieces and one missing capability:

- `FilesystemIsolation.probe()` reports whether a verified driver exists (`windows-appcontainer`,
  `macos-vm`, or `none`) and what it can enforce.
- `WindowsSandboxDriver` verifies a packaged AppContainer launcher against a build-time manifest, hash
  and a real allow/deny self-test before reporting anything.
- `SandboxDriver` reduces that to a `Probe` for policy code.
- `SandboxGateway.external` admits a **one-shot** surface to the confined launcher and refuses a
  **long-running** surface unless the driver reports `streaming`.

Both shipped drivers report `streaming: false`: the launcher executes one request and exits, and the
macOS VM driver does not host a bidirectional process either. `SandboxGateway.plugin(probe)` therefore
denies every external plugin, and `PluginSupervisor` turns that denial into a reported state instead of
starting the module.

On this machine `FilesystemIsolation.probe()` returns `driver: "none", enforced: false` because the
launcher has not been verified; the refusal is identical, which is the point of failing closed.

## 4. Trust boundary

```
        ┌──────────────────────────── server process ────────────────────────────┐
        │ built-ins · SDK/instance plugins · approvals · audit · credentials     │
        │  ▲                                                                     │
        │  │ typed, brokered requests only (to be implemented)                    │
        └──┼─────────────────────────────────────────────────────────────────────┘
           │  stdio, schema-validated, capability-checked, size- and time-bounded
        ┌──┴───────────────── confined plugin process ───────────────────────────┐
        │ plugin code · no approval key · no provider keys · project roots only  │
        └────────────────────────────────────────────────────────────────────────┘
```

The boundary does not exist yet: the right-hand box is exactly what `streaming` would unlock.

## 5. What MP-WP05 still requires

1. **A streaming driver.** The launcher must host a bidirectional stdio session inside AppContainer
   (and the macOS VM equivalent), report `streaming: true` only after its own verification, and expose
   cancellation plus tree termination. Until then no plugin may run.
2. **A brokered host.** `@openbots/plugin` currently hands plugin code the in-process Effect host.
   An isolated runtime needs a client that implements the same domains (command, tool, rpc, storage,
   permission, session, provider, mcp, skill, …) over the stdio protocol, with schemas on both sides,
   per-request capability checks, size caps, timeouts and duplicate suppression.
3. **Capability enforcement at the broker**, not in the plugin: project identity, filesystem roots,
   network, credentials (references only), AI usage, browser, scheduling. Approval answers are never
   visible to the plugin.
4. **Resource limits** the driver can enforce (memory, process count, timeout) versus advisory limits
   counted by the broker; the two must be labelled differently in any report.
5. **Lifecycle states** beyond `active`/`failed`/`disabled`: starting, stopping, blocked, revoked,
   updating. `Plugin.State` is a schema change and needs `bun run generate`.
6. **Audit** of runtime identity, capability decisions and violations in the existing bounded
   `extension_audit` table.

## 6. Threat model (today)

- An external plugin **cannot** execute, so it cannot read files, reach the network, read the
  environment, spawn processes or touch the approval key. This is the only claim the current build
  supports.
- A malicious **built-in** is out of scope: built-ins ship with the application.
- An attacker who can already run code in the server process has the owner's authority; process
  isolation of plugins does not change that.
- OS-level automation of the desktop UI (clicking the native approval dialog) is **not** addressed by
  this work and is not claimed to be.
- Package trust (signature, archive digest) and marketplace distribution are separate and also open.

## 7. Platform matrix

| Platform | Confinement driver | Streaming | External plugins |
| --- | --- | --- | --- |
| Windows | AppContainer launcher, requires a packaged, verified artifact | no | refused |
| macOS | VM guest helper, requires a pinned image | no | refused |
| Linux / other | none | no | refused |

Windows isolation was **not demonstrated** for this revision: the launcher is not verified on this
host and no packaged artifact exists. macOS is **NOT TESTED**.

## 8. Security regression matrix

| Case | Today |
| --- | --- |
| Unapproved plugin activation | refused before import (`activation-authorization.test.ts`) |
| Authorized plugin without a hosting driver | refused before import (`activation-authorization.test.ts`) |
| Built-in / SDK plugin still activates | covered by `plugin/supervisor.test.ts` |
| Gateway refuses long-running surfaces | `sandbox-gateway.test.ts` |
| Filesystem escape, symlink/junction, network, credential extraction, subprocess creation, IPC invocation, manifest tampering, identity impersonation, content change after approval, permission escalation, revoked permission, removed project, timeout, memory, IPC flood, crash, cancellation | **not testable yet** — the code under test cannot start. Each case belongs to the runtime work in §5. |

## 9. Migration

Legacy plugins (hand-added configuration entries, `plugin/`/`plugins/` directories) already stop at
the approval gate from MP-WP04D, and now also at the runtime gate. Nothing is deleted: each one is
listed with the reason and can be approved, enabled or removed by its owner. When a streaming driver
lands, an approved plugin starts without further action.

## 10. Known limitations

- No isolated runtime, so no external plugin execution.
- No capability broker, so no runtime permission enforcement, revocation or resource accounting.
- No runtime audit records.
- `Plugin.State` cannot express a runtime lifecycle.
- Package trust and marketplace distribution remain open.
