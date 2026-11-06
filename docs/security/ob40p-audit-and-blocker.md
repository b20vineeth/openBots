# OB-40P: default-on enforcement — audit and blocker

Branch `feature/OB-40P-default-sandbox-enforcement`, based on `decd2286` (origin/main at the
time of writing). This document records the execution-surface audit and why default-on confinement
was not implemented in this package. **OB-40 remains incomplete and is not release ready.**

## Execution-surface audit (agent-controlled paths)

| Path | Where | Process identity | Filesystem | Network | Credentials | Isolation today |
|---|---|---|---|---|---|---|
| Shell tool | `packages/core/src/shell.ts` (`Shell.create`, `startSandboxed`) | user's own token | whole user profile when policy is absent; project root when a sandbox policy owns shell | unrestricted | inherited environment minus a reserved/secret-name filter | AppContainer **only** when the project policy names `shell.execute` or is read-only, and the launcher verifies |
| Terminal / PTY | `packages/core/src/pty.ts:184`, `persistent-pty/daemon.ts:234` | user's own token | whole user profile | unrestricted | full `process.env` plus caller overrides | none |
| MCP stdio servers | `packages/core/src/mcp/stdio.ts:86` | user's own token | whole user profile | unrestricted | `ProcessEnvironment.forChild` allowlist | none (env filtering only) |
| Plugin / custom CLI execution | `packages/core/src/environment/exec-defaults.ts:87`, `workspace.ts:295` | user's own token | whole user profile | unrestricted | inherited | none |
| Background/integration processes | `packages/core/src/integration.ts:663`, `persistent-pty/daemon.ts` | user's own token | whole user profile | unrestricted | inherited | none |
| Ripgrep / archive tools | `packages/core/src/ripgrep.ts:127`, `ripgrep/archive.ts` | user's own token | read access to searched paths | none | none | none |
| Git helpers | `packages/core/src/extension-repository/git.ts:80` | user's own token | repository plus user git config | git remotes | git credential helper | none |
| Credential keystore | `packages/core/src/credential/keystore.ts:65` | user's own token | OS keystore | none | the secret being stored | OS keystore ACLs only |
| Subagents | same shell/tool registry as the parent | user's own token | inherits the parent's tools | inherits | inherits | same as the tool they call |
| Browser automation | external MCP/plugin, not in `packages/core` | the browser's own process | browser profile | browser's own policy | browser cookies/sessions | none from this build |

Only the shell path has a kernel-confinement driver. Every other path is a direct spawn or an
in-process integration with the user's own authority. Network-only integrations (fetch tools, the
network service) never spawn a process, so AppContainer is not the right control for them; their
control point is the destination policy in `packages/core/src/network/`.

## Why default-on was not implemented here

Making agent shell confined by default is a one-line policy change (`owns()` returning true when no
policy row exists). It is not a one-line *safe* change, for three reasons the brief's stop condition
covers:

1. **No confinement driver exists outside Windows.** `FilesystemIsolation.probe()` reports
   `enforced: false` on macOS and Linux, because `sandbox-exec` is deprecated and no Linux mechanism
   is implemented. Default-on with "fail closed when isolation is unavailable" therefore refuses
   *every* agent shell command on those platforms. That is a product decision, not an implementation
   detail: it would disable shell execution for every macOS and Linux user, and this package cannot
   verify a replacement driver. Implementing it without that decision would be either a silent
   unconfined fallback (forbidden) or a product-breaking regression.
2. **Runtime coverage is unverified.** The launcher grants the project root plus read/execute on the
   executable's own directory. Bun, Node, package managers, Git, and test runners also load from
   global install directories, caches under the user profile, and (for Git) the user's global config
   and credential helper. Granting those "minimally" is a real design and verification effort: each
   grant widens the boundary, and none of it has been measured against real AppContainer runs. The
   current shell suite demonstrates `cmd.exe`/PowerShell commands only.
3. **Default-on invalidates the existing shell contract.** 57 shell tests in
   `packages/core/test/tool-shell.test.ts` exercise the direct-spawn path, and on non-Windows hosts
   the whole file would become refusal tests. Flipping the default without the driver and runtime
   work above would turn working product behavior into refusals, and the "verified" evidence would
   not exist for the configurations users actually run.

Per the package instruction to stop rather than substitute unrestricted execution, no default was
flipped and no policy bypass was added. What was verified in this package:

- Baseline `decd2286` fetched and confirmed as `origin/main`, clean tree, no unmerged security work
  on other local branches.
- The audit above, from source rather than assumption.
- The existing Windows gate still behaves as verified in OB-40: sandbox-owned policies refuse when
  the driver is unverified, and the AppContainer integration suite remains the only confinement
  evidence in the build.

## What a safe default-on package needs (decision required)

1. Choose the non-Windows story: implement a Linux sandbox (for example Landlock/seccomp or
   bubblewrap) and a signed macOS profile, **or** approve an explicit operator-level
   "unconfined" mode that is off by default and recorded as `enforcement: unavailable` in the audit
   trail. Without one of these, fail-closed default-on disables agent shell on macOS and Linux.
2. Define the default grant precisely: project read-only or project read-write, and whether network
   is off (today the container has no network capability at all, so builds that fetch dependencies
   fail).
3. Grant and verify the runtimes (Bun, Node, Git, package managers, test runners) with real
   AppContainer runs, recording exactly which directories each needs.
4. Then flip the default, extend the suite with default-on cases, and only then claim default
   enforcement.

## Network policy findings

- The AppContainer job has no network capability, so sandboxed shell commands cannot reach the
  network at all; this is stronger than the requested "disabled unless authorized" but it also means
  no allow-list is possible inside the sandbox today.
- Destination policy exists for the fetch/network service (`packages/core/src/network/policy.ts`,
  `address.ts`, `service.ts`), including private-address denial. It does not apply to spawned
  processes, which is exactly the bypass the brief asks about; closing it needs a per-sandbox network
  control (WFP/firewall rule per profile) that this package did not implement or verify.
- Credential exposure on spawn paths is reduced by allowlist filtering (MCP stdio) and by the
  reserved/secret-name filter (shell), but the PTY path still passes the full parent environment.

## Status

- Default-on shell enforcement: **NOT IMPLEMENTED** (blocked, see above).
- Startup verification moved into startup: **NOT IMPLEMENTED**; verification still runs on the first
  sandboxed command (`packages/core/src/shell.ts`, `planFor`).
- Execution coverage for non-shell paths: **NONE** beyond the environment filtering that already
  existed.
- OB-40 completion: **incomplete**, not release ready.
