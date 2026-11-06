# OB-40T: default-on ShellTool and PTY enforcement

Status: **PARTIAL / BLOCKED — default-on NOT enabled, PTY confinement NOT implemented, macOS NOT
RUN.** Host: Windows 11 x64. Nothing was merged.

Branch: `feature/OB-40T-default-on-shell-pty`, cut from `origin/main` = `5a8bdd20`.

## 1. Git baseline

| Check | Result |
|---|---|
| `main` / `origin/main` | `5a8bdd20` — identical before and after (verified with `git rev-parse`) |
| Branch | `feature/OB-40T-default-on-shell-pty` from `origin/main` |
| Unrelated work preserved | two untracked OB-40Q docs and two analysis docs untouched and uncommitted |
| Unmerged predecessors | OB-40S-03 (`708278de`), OB-40R-VM (`f0694716`) — neither is a dependency of this branch |
| Reset / clean / rebase / force-push | none |

## 2. Execution-path inventory

| Path | Entry point | Launcher | Policy evaluation | Driver | Verdict |
|---|---|---|---|---|---|
| Agent one-shot shell (SandboxTool) | `Shell.create` → `startSandboxed` (`packages/core/src/shell.ts`) | `SandboxShell.start` → `openbots-sandbox.exe` | `SandboxService.evaluate` + `SandboxLaunch.plan` | Windows AppContainer | **confined when the project owns shell execution**; ordinary otherwise |
| Shell pipeline / nested subprocess | same call, one command string | confined child runs the interpreter, so children inherit the container | same | same | confined with the parent |
| Background shell job | `Shell.create` with a trailing `&`, tracked by the same registry | same | same | same | confined with the parent |
| PTY, non-persistent | `Pty.create` (`packages/core/src/pty.ts`) → `#pty` `spawn` | node-pty, **direct** | none | none | **unconfined** |
| PTY, persistent (session terminal) | `PersistentPty.create` (`packages/core/src/persistent-pty/index.ts`) → daemon | daemon process spawns the shell, **direct** | none | none | **unconfined** |
| Terminal restart / reconnect | `PersistentPty` handoff and socket attach | reuses the daemon PTY | none | none | unconfined (inherits the gap above) |
| Agent tool retries | `Shell.create` again | same as one-shot | re-evaluated at launch | same | confined with the parent |
| Cancellation / revocation | `SandboxExecution.revoke` → `run.cancel` → cancel file → Job Object kill | launcher | re-read at launch | same | confined |
| Session restoration | durable session replay; shell commands are not restored | — | — | — | no execution |
| Plugin host terminals | `plugin/host.ts` via `PersistentPty` | daemon | none | none | unconfined, outside agent shell tooling |
| External CLI / MCP execution | `cli-agent.ts`, MCP client | direct spawn | sandbox capability only | none | **out of scope**, unconfined |

Direct-spawn bypasses that exist today, named rather than counted as covered: `Pty.create`,
`PersistentPty`'s daemon, the plugin host's terminals, external CLI providers and MCP servers. None of
them is the ShellTool; the first two are the PTY gap this package could not close.

## 3. Gateway architecture

`packages/core/src/sandbox/gateway.ts` is now the single admission point for agent-controlled
execution. `Shell.create` routes through `SandboxGateway.shell(...)`, which resolves the stored
project policy, the session's elevations, the verified driver status and the working directory, and
returns exactly one of: a confined plan (roots, capabilities), an ordinary plan, or a refusal. The
gateway owns `terminal(...)` too, which is the admission a PTY must pass once a driver can host one.

The gateway never spawns: it decides, and `SandboxShell` executes the decision through the launcher.
A refusal is a `SandboxLaunch.RefusedError`, so there is no code path from a refusal to an
unconfined spawn.

## 4. Windows implementation results

- Verified driver: AppContainer launcher v0.7.0, protocol 2, hash-pinned manifest, real allow/deny
  self-test. `capabilities` now reports `terminal: false` — the launcher executes one request and
  exits and cannot host an interactive PTY.
- Confined agent shell: works (see §6). The gateway is behaviour-preserving: projects that own shell
  execution are confined exactly as before.
- **Default-on was implemented and then deliberately not enabled.** Switching admission from "the
  project owns shell execution" to "the session is an agent" turned **25 of 114 shell tests red**
  (13 new failures), including two 15-second hangs, because the confined path's captured output
  differs from the ordinary path. Per the package's own rule ("do not enable default-on until the
  required capabilities are verified"), it stays off until that integration is fixed.

## 5. macOS implementation results

**BLOCKED.** There is no verified macOS driver: `FilesystemIsolation.probe()` on darwin reports
`enforced: false` because the OB-40R-VM helper has never been compiled, signed, or run, and the
guest image does not exist. No macOS case ran. macOS acceptance is **NOT RUN**, not passed.

## 6. ShellTool test matrix (Windows, real AppContainer)

| Case | Result |
|---|---|
| Agent command in a project that owns shell execution | PASS (`ShellTool sandboxed execution`) |
| Environment secret not passed into the sandbox | PASS |
| Missing launcher fails closed (no unrestricted fallback) | PASS |
| Corrupted launcher fails closed | PASS |
| Nested subprocess / pipelines | PASS (existing confined fixtures) |
| Authorised project writes, read-only denial, outside-root denial, junction denial, unapproved executable | PASS (`test/windows-runtime.test.ts`, 6 cases) |
| Timeout / cancellation / tree termination | PASS (`windows-launcher-acceptance.ps1`: timeout → 124, cancel → 125) |
| Policy revocation terminates a live execution | PASS (`SandboxExecution.revoke` path, existing coverage) |
| Default-on admission for a project with no stored policy | **NOT ENABLED** — see §4 |

## 7. PTY test matrix

| Case | Result |
|---|---|
| Agent terminal admission (gateway) | PASS — refused `isolation_unsupported` (unit test) |
| Human terminal admission | PASS — ordinary path (unit test) |
| Agent terminal once a driver reports `terminal: true` | PASS — admitted (unit test) |
| Confined PTY creation, resize, cancellation, tree cleanup | **NOT RUN** — no driver hosts a PTY |
| Persistent session restart with confinement | **NOT RUN** — same blocker |
| Cross-project session reuse | **NOT VERIFIED** — the daemon is per session, but that is not a confinement claim |

PTY execution is therefore **blocked, not protected**: no PTY is confined on any platform today.

## 8. Security regression results

| Check | Result |
|---|---|
| Shell/session suites with this change | 102 pass, 12 fail |
| Same suites on `origin/main` for this host | 102 pass, 12 fail — **identical set** (ShellTool line limits, PowerShell-native cases, Session.shell timing) |
| Sandbox + driver + request + budget + gateway | 59 pass, 0 fail |
| typecheck (packages/core) | clean, 1,923 files |
| oxlint (changed files) | 0 warnings, 0 errors |
| Unconfined fallback introduced | none — every new refusal path ends without a spawn |

The 12 failures are pre-existing on this host and are not caused by this change; they are recorded as
a limitation rather than claimed as passes.

## 9. Performance measurements

**Not re-measured in this package.** The gateway adds one function call per admitted command, before
launch, so no per-command overhead is expected; the previously recorded Windows figures stand
(trivial confined command 392–447 ms wall clock, `bun --version` ≈0.9 s, timeout case exactly
1066 ms → exit 124). A cold/warm comparison was not run, and no claim is made that the reported
Windows startup improvement was preserved or lost.

## 10. Remaining blockers

1. **Default-on admission** — blocked by the confined-path output difference and two hangs (§4). Fix
   the shell integration, then flip admission and re-run the full shell matrix.
2. **PTY confinement** — the launcher needs mode: a long-lived ConPTY inside the AppContainer with
   per-command policy re-evaluation, resize, and tree kill. Until then every PTY is unconfined, and
   agent terminals are refused by the gateway but nothing calls it yet.
3. **Calling the terminal gate** — `Pty.create` and `PersistentPty.create` have no policy access, so
   wiring the gate needs the sandbox service at those boundaries; refusing every terminal instead
   would remove the user-facing terminal feature and needs product sign-off.
4. **macOS** — no verified driver, no hardware, no PTY story.
5. **Other unconfined execution** — plugin terminals, external CLI providers, MCP servers.
6. **Existing policy migration** — untouched: no stored policy was rewritten, and the restrictive
   fallback for unreadable policies is unchanged.

## 11. Commit hashes

One commit on this branch (see §12 for the push result). No other branch was touched.

## 12. PR and merge status

Pushed to `origin/feature/OB-40T-default-on-shell-pty` for review. **Not merged**: the completion
rule requires ShellTool and PTY default-on enforcement verified on both Windows and macOS. No PR was
opened because `gh` is unavailable on this host; the compare link is in the push output.

## 13. OB-40T completion assessment

**INCOMPLETE.** OB-40T cannot be `COMPLETE_VERIFIED`: macOS has no driver or evidence, PTY
confinement does not exist, and default-on is not enabled. What this package did deliver is the
admission seam (`SandboxGateway`), honest capability reporting that now distinguishes shell from
terminal confinement, and test evidence naming exactly what blocks the rest. OB-40 and Phase 1
remain incomplete.
