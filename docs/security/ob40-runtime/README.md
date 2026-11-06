# OB-40 runtime enforcement wiring: audit and blockers

Status: **NOT IMPLEMENTED / NOT MERGED.** Default-on confinement, startup health wiring, registry
integration and recovery were *not* enabled. This document records why, with measurements taken on
this host at baseline `e176c54a`, so the next attempt starts from evidence instead of repeating a
known-bad change.

## 1. What is actually wired today

| Component | State | Evidence |
|---|---|---|
| `SandboxGateway.shell` | **wired** | `Shell.planFor` calls it on every session shell, then `sandbox.evaluate` re-reads the policy floor |
| `SandboxLaunch.plan` | **wired** | decides `sandbox` / `deny` / `ordinary`; `ordinary` is returned whenever `owns(policy)` is false |
| `SandboxShell.start` | **wired** | spawns the launcher, registers the run, follows the output file, cancels through the flag file |
| `SandboxExecution.register/revoke` | **wired** | a policy write terminates live jobs via `revokeProject` |
| `SandboxHealth.verify` | **not wired** | no startup call site; `ready()` gates nothing |
| `SandboxRegistry` | **not wired** | `Shell.startSandboxed` writes no workload row |
| Crash recovery | **not wired** | nothing reconciles on boot |
| Default-on admission | **not enabled** | `owns()` is true only for `read-only` or an explicit `shell.execute`; `PolicyDefault` is `standard` |

`ordinary` at `SandboxLaunch.plan` is the unrestricted path: `Shell.create` then spawns the command
directly through `ChildProcess`. That is the gap this work package was meant to close.

## 2. Why default-on was not switched on

`Runtime.plan` decides which runtimes a confined command may use, and the container grants only the
directories that plan returns. The measured runtime matrix inside the AppContainer (OB-40X, launcher
v0.7.0) is:

```
node --version   -> 'node' is not recognized as an internal or external command
npm --version    -> 'npm' is not recognized ...
bun --version    -> 'bun' is not recognized ...
git --version    -> 'git' is not recognized ...
git init .       -> 'git' is not recognized ...
python --version -> 'python' is not recognized ...
echo AUDIT_OK    -> AUDIT_OK                       (cmd works)
```

Every ordinary agent command (`npm test`, `git status`, `bun run`, a TypeScript build) therefore
fails inside the container. Switching admission from "this project owns shell execution" to "this
session is an agent" would convert those failures into refusals for all projects, and the shell suite
re-ran the earlier experiment's outcome: 13 new failures and two 15 s hangs (OB-40T record).

Making the confined path usable needs the runtime tree provisioned into a location the container can
read and execute — the volume-root provisioning script from OB-40S-03 plus an ACL grant. §7 of this
work package forbids changing Windows volume-root ACLs automatically, so that step needs explicit
user approval and a documented least-privilege grant. Without it, "default-on" is not a security
improvement; it is an outage.

## 3. What the next attempt needs

1. **Runtime provisioning (blocking):** an approved least-privilege grant for the runtime directories,
   so `Runtime.plan` can resolve node/npm/git/bun inside the container. Until then the container can
   run only `cmd` builtins.
2. **Confined output parity:** the launcher writes combined output to a file that `SandboxShell.follow`
   tails; the shell tool's line-limit and `"(no output)"` handling differ from the direct-spawn path.
   That difference must be reconciled in `Shell.result`, not hidden in the launcher.
3. **Hang diagnosis:** the two 15 s cases in the earlier attempt did not reproduce outside the
   changed admission, so they must be reproduced with tracing before the switch, not after.
4. **Then, in order:** `SandboxLaunch.plan({ agentControlled })` → `Shell.planFor` passes the session's
   agent identity → `SandboxRegistry.record` at `SandboxShell.start` with the launcher PID and its OS
   start time → `transition` on exit/cancel → `SandboxHealth.bootstrap` at server start verifying the
   driver and reconciling the registry with `ProcessIdentity.matches`.
5. **Startup health** must run before the first admission and expose `verified | degraded |
   unavailable | unsupported` to the UI; `degraded` blocks execution exactly like `unavailable`.

## 4. What was verified for this record

- Baseline `main` = `origin/main` = `e176c54a`; branch `feature/OB-40-runtime-enforcement` created from it.
- `bun run typecheck`: clean, 1,937 files.
- Sandbox/gateway/network/lifecycle/runtime suites: 72 pass, 0 fail.
- Shell/session suites: 68 pass, 12 fail — the same 12 documented since OB-40T (9 `Session.shell`
  timing cases, 2 PowerShell-native ordinary-syntax cases, 1 line-limit case); no new failures.
- Launcher acceptance suite: 13/13 PASS (`DECISION=PASS`) including `no-unconfined-fallback`.

No application file was changed, nothing was merged, and no default was switched.
