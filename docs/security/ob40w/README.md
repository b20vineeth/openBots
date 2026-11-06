# OB-40W: sandbox startup verification, crash recovery and lifecycle

Status: **PARTIAL / BLOCKED.** Startup verification and the recovery registry are implemented and
tested against the real Windows launcher; neither is wired into the application's startup or shell
path yet, and macOS has nothing to verify. Nothing merged.

Branch: `feature/OB-40W-sandbox-lifecycle`, cut from `origin/main` = `5a8bdd20`.

## 1. Git baseline

| Check | Result |
|---|---|
| `main` / `origin/main` | `5a8bdd20` — identical before and after |
| Branch | from `origin/main`; only one worktree |
| Unmerged predecessors | OB-40S-03 `708278de`, OB-40R-VM `f0694716`, OB-40T `6563c2ec`, OB-40U `e169b2a3`, OB-40V `3eb5b329` — none merged, none a dependency |
| Untracked work preserved | the four planning docs, untouched |
| Reset / clean / overwrite / rebase / force-push | none |

## 2. Startup verification architecture

`packages/core/src/sandbox/health.ts` answers one question at startup: **may an agent process run
now?** It runs the driver's own verification (manifest identity, artifact hash, protocol version,
container launch, allow/deny self-test), converts the result into a health record and caches it.

| State | Meaning | May execute |
|---|---|---|
| `verified` | driver enforced and every mandatory capability reported | yes |
| `degraded` | driver enforced but a mandatory capability is missing | **no** |
| `unavailable` | no driver on this platform, or verification failed | **no** |
| `unsupported` | platform has no confinement mechanism at all | **no** |

Mandatory set checked: `filesystem`, `memoryLimit`, `activeProcessLimit`, `timeout`, `cancellation`,
`treeTermination`, `networkDeny`. The record carries platform, arch, driver, launcher path and
version, protocol version, the full capability block, the failed list, the verification timestamp and
the reason.

**A real defect fixed here:** a failed verification used to leave a previous success in the driver's
cache, so a tampered launcher could still report `enforced: true`. `fail()` now clears the cached
verification, and the test proves a good-then-tampered sequence ends at `unavailable` and
`ready() === false`.

## 3. Lifecycle registry design

`packages/core/src/sandbox/registry.ts` persists one JSON array: execution ID, project, optional
session/agent/tool, sandbox ID, driver, PID **plus the OS-reported start time**, start time, policy
revision, budget, state, termination reason, update time. States: `preparing`, `running`,
`cancelling`, `terminated`, `failed`, `cleanup-pending`. Writes are atomic (temp file + rename), a
corrupt file reads as empty (so it can neither authorize nor terminate anything), and `prune` drops
finished entries.

Nothing sensitive is stored: no command line, no environment, no credentials, no output.

`packages/core/src/sandbox/process-identity.ts` supplies the OS evidence: `startTime(pid)` (PowerShell
`Get-Process.StartTime` on Windows, `ps -o lstart=` elsewhere), `alive(pid)`, and `matches(pid,
recorded)` which compares the start time, so a **reused PID is never mistaken for the workload**.

## 4. Windows implementation results

| Case | Result |
|---|---|
| Clean startup against the packaged launcher | PASS — `verified`, driver `windows-appcontainer`, `failed: []`, `networkDeny: true` (≈650 ms including self-test) |
| Missing launcher | PASS — `unavailable`, `failed` lists every mandatory capability, `ready() === false` |
| Tampered launcher after a good verification | PASS — `unavailable`, cache invalidated (≈291 ms) |
| Real process identity read | PASS — live `bun` child: start time read, `matches` true for the recorded value, false for a different one (≈1.3 s incl. PowerShell) |
| Recovery decisions | PASS — matched identity terminated; reused PID **not** terminated and reported; gone and pid-less workloads marked failed |
| Launcher/ACL/profile cleanup audit | **NOT RUN** — no end-to-end launcher crash test; see §10 |
| Stale AppContainer profile or ACL accumulation | **NOT MEASURED** — the launcher creates profiles with `CapabilityCount = 0` and grants per execution; whether profiles accumulate across thousands of runs is unmeasured |

## 5. macOS implementation results

**BLOCKED.** There is no verified macOS driver (the OB-40R-VM helper was never compiled), so there is
nothing to verify, no guest to recover and no VM to clean up. `SandboxHealth.verify()` on darwin
returns `unavailable` with the driver's reason.

## 6. Crash recovery results

Recovery logic is implemented and unit-tested with injected OS truth, plus one real process for the
identity check. **End-to-end crash recovery is NOT RUN**: the registry is not yet written by
`SandboxShell`/`SandboxExecution`, so a real desktop crash, backend crash or forced termination
produces no registry entries to reconcile. The decision table is tested; the wiring is not.

## 7. Policy revocation results

Existing behaviour is unchanged: `SandboxExecution.revoke` terminates live executions when a
project's policy changes (OB-40P). Network-policy revocation does not exist (OB-40V has no
destination policy), and the registry has no revocation-specific path beyond termination. The
requirement "prevent automatic restart under stale permissions" is met only for shell executions that
re-evaluate policy at launch; background and MCP workloads are unconfined and restartable (OB-40U).

## 8. Security tests

```
packages/core: bun test test/sandbox-lifecycle.test.ts → 7 pass, 0 fail, 26 assertions, 2.53 s
bun run typecheck → no type errors in 1,925 files
oxlint (changed files) → 0 warnings, 0 errors
```

Included: verified/missing/tampered launcher, cache invalidation, registry persistence and pruning,
corrupt-file handling, identity-matched termination, reused-PID refusal, branch-abandoned workloads,
and a real PID identity read against a live child. Not run: desktop crash, backend crash, forced
termination, orphan sweep against real sandboxes, concurrent workload cleanup, launcher crash. No
unrelated system process was touched by any test.

## 9. Performance measurements

| Measurement | Value |
|---|---|
| Full verification, real launcher (self-test included) | ≈650 ms |
| Verification of a tampered artifact | ≈291 ms |
| Cached verification on a repeat call | not separately measured; the driver returns the cached result for an unchanged artifact identity, and the admission function is a struct comparison |
| First vs subsequent command startup | not re-measured here; 392–447 ms trivial confined command from earlier packages |
| Cleanup | not measured end-to-end (no wiring) |

Verification is cached by artifact identity (path, hash, version, protocol, policy key), so replacing
the launcher or image invalidates it while a project's policy revision does not — a policy never
changes what the driver can enforce.

## 10. Remaining blockers

1. **Wiring** — `SandboxHealth.verify()` is not called at server/desktop startup, `ready()` gates
   nothing yet, and the registry is not recorded by `SandboxShell`/`SandboxExecution`, so crash
   recovery is theoretical.
2. **UI** — no health surface exists in the app; §12's Ready/Unavailable/Repair states are not shown.
   The record shape is ready for it, but nothing renders it.
3. **Cancellation confirmation** — a cancel response is still emitted when the launcher is asked to
   cancel, not after termination is confirmed for every surface; PTY/MCP/plugin cancellation does not
   reach a sandbox at all (OB-40T/OB-40U).
4. **Windows resource hygiene** — AppContainer profile and ACL accumulation over many runs is
   unmeasured, and stale grants are not swept.
5. **Desktop build** — not run in this package.
6. **macOS** — no driver, no evidence.

## 11. Files changed

| File | Change |
|---|---|
| `packages/core/src/sandbox/health.ts` | New: `State`, `Record`, `verify`, `current`, `ready`, mandatory-capability check |
| `packages/core/src/sandbox/process-identity.ts` | New: OS start-time identity, aliveness, match |
| `packages/core/src/sandbox/registry.ts` | New: durable workloads, atomic save, transitions, prune, reconcile |
| `packages/core/src/filesystem/isolation.ts` | `Capabilities` gains `networkDeny` |
| `packages/core/src/filesystem/windows-driver.ts` | Reports `networkDeny: true`; a failed verification now clears the cached success |
| `packages/core/test/sandbox-lifecycle.test.ts` | 7 cases (real launcher, tamper, registry, reused PID, real process identity) |

## 12. Commit hashes

One commit on this branch (see §13).

## 13. PR and merge status

Pushed to `origin/feature/OB-40W-sandbox-lifecycle`. **Not merged**: the completion rule requires
startup verification, crash recovery and cleanup to pass real security tests on both platforms. No PR
opened — `gh` is unavailable here; the compare link is in the push output.

## 14. OB-40W completion assessment

**INCOMPLETE.** The verification and recovery primitives exist and are tested against the real
launcher, including the tampered-artifact case that used to reuse a stale success. Nothing is wired,
so a crash today leaves no registry to reconcile, the app shows no sandbox health, and macOS has no
driver to verify. OB-40 and Phase 1 remain incomplete.

### Cross-platform acceptance matrix

| Capability | Windows | macOS |
|---|---|---|
| Startup verification | PASS (real launcher, 3 cases) | BLOCKED |
| Launcher integrity | PASS (hash + manifest, tamper test) | BLOCKED |
| Capability probing | PASS | BLOCKED |
| Crash recovery | NOT RUN (logic tested, not wired) | BLOCKED |
| Orphan cleanup | NOT RUN | BLOCKED |
| Policy revocation | PASS for shell (existing), NOT RUN for other surfaces | BLOCKED |
| Process termination | PASS (identity-matched, reused PID refused) | BLOCKED |
| Resource cleanup | NOT RUN | BLOCKED |
| Startup performance | PASS (measured, ≈650 ms cold) | NOT RUN |
| Real OS tests | PASS (launcher, identity) | NOT RUN |
