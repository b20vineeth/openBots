# Native confinement foundation

Evaluation date: 2026-11-06. Host: Windows 11 x64. Branch
`feature/OB-40-agent-security-sandbox`, HEAD `934b3705`. macOS was not available.

## Evidence: today's boundary

A child process launched through Bun's spawner, from a workspace directory, read a
synthetic marker file outside that directory, wrote a new file outside it, and exited 0:

```
read  = READ_ALLOWED:SYNTHETIC_SECRET_MARKER
write = WRITE_ALLOWED
outside listing: escape.txt secret.txt
```

Filesystem containment for child processes therefore does not exist. OB-40C's scope
checks decide only what the application's own tools open; a child that calls native
filesystem APIs bypasses them. MCP stdio environments are sanitized (commit
`60c2d7c4`), but the shell and external-CLI paths are not yet routed through that
boundary, and environment sanitization is not filesystem confinement either.

## Mechanism evaluation

| Mechanism | Unprivileged | Filesystem | Network | Lifecycle | Resources | Verdict |
|---|---|---|---|---|---|---|
| Windows Job Objects | yes | no | no | yes | memory/CPU | tree containment only |
| Windows restricted token | token creation yes, launch no | yes, once assigned | partly (SIDs) | yes | via job | needs native helper plus an administrator-held privilege |
| Windows AppContainer | profile yes, launch no | yes | yes (capability SIDs) | yes | via job | launch needs a different privilege or a service |
| Windows low integrity | no (needs token edit) | blocks writes, **not reads** | no | yes | no | cannot protect other projects' files |
| Windows ACLs on workspace | yes | no | no | no | no | child runs as the same user; DACLs cannot distinguish it |
| Windows SAFER levels | yes | no | no | no | no | drops the administrator group only; DACL reach unchanged |
| macOS `sandbox-exec` | deprecated | yes | yes | yes | limits | not suitable for production; no signed profile |
| macOS App Sandbox entitlements | signed helper | yes | yes | yes | limits | per-app, not per-agent; signing and distribution work |

The blocker is identity, not policy: every mechanism that can deny a child a path gives
that child a different security identity (restricted token, AppContainer SID, sandbox
profile). Creating and assigning that identity is exactly the step that needs native code
and, on Windows, a privilege the product must not require for normal operation.

## Why no prototype was produced

A launcher that changes the child's identity must be compiled: `CreateRestrictedToken`
plus `CreateProcessAsUser`, or an AppContainer token via
`PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES`, or a signed macOS helper applying a
sandbox profile. A JavaScript or PowerShell launcher cannot change identity, so any
prototype built from them would demonstrate policy, not confinement — precisely the
evidence this package exists to avoid fabricating. This environment has no such helper,
no signing identity, and no macOS host.

## Options and tradeoffs

- **A. Bundle a signed native launcher** (Rust or C++ per platform). Highest fidelity:
  real filesystem/network denial, unprivileged at runtime, Job Object lifecycle and
  memory limits. Cost: build pipeline, code signing for both platforms, installer
  changes, and a stable launcher protocol to version.
- **B. OS sandbox profiles via a signed helper** on macOS and an AppContainer launcher
  on Windows. Same signing cost, tighter network control, more platform-specific
  behaviour to verify.
- **C. Refuse untrusted process execution when no launcher exists.** No new dependency,
  strictly fail-closed, but shell, MCP stdio, plugins, and external CLIs stop working on
  hosts without the launcher.
- **D. Policy-only enforcement (status quo).** No P0 fix; must never be described as
  isolation.

## Integration plan if A is chosen

1. Launcher takes a job specification (workspace roots, temp directory, environment,
   budget, capabilities) on stdin and returns the child's handles.
2. It creates the restricted token or AppContainer, grants the workspace and temp
   directory to that identity, assigns a Job Object with kill-on-close and memory limits,
   then starts the process.
3. `FilesystemIsolation.probe()` reports the launcher driver and whether it is verified;
   `ProcessBudget.validate({ isolation: "required" })` then allows what it currently
   refuses.
4. The shared spawner routes shell, PTY, MCP stdio, and external CLI launches through the
   launcher, recording driver, budget, and cleanup outcome in the audit trail.
5. Verify with real child processes: unauthorized read denied, unauthorized write denied,
   descendant killed with the job, memory limit enforced, authorized Git and build
   commands still working.

## Decision

Blocked. No enforcement change was made by this evaluation. OB-40C, OB-40D, and OB-40F
remain incomplete, and OB-40 is not release ready.
