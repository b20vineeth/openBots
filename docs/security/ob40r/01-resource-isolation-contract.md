# 01 — Resource isolation contract assessment

Assessment of the shipped contract in `ProcessBudget` and `FilesystemIsolation` against the
package's mandatory capabilities, on Windows (implemented) and macOS (not implemented).

## 1. The contract as it exists in code

`packages/core/src/process/budget.ts` defines the budget a caller may request
(`maxRuntimeMs`, `maxOutputBytes`, optional `maxMemoryBytes`, optional `maxProcesses`) and the
capability set a confinement driver must provide (`Requirements`: `memoryLimit`,
`activeProcessLimit`, `timeout`, `cancellation`, `treeTermination`, `cpuRate`).

`packages/core/src/filesystem/isolation.ts` publishes what a driver reports
(`Capabilities`: `filesystem: true`, `memoryLimit`, `activeProcessLimit`, `timeout`,
`cancellation`, `treeTermination`, `cpuRate: false`, `networkDestination: false`) and is the
only source of `enforced: true`.

`validate({ isolation: "required", requires })` denies with `isolation_capability_missing`
when any requested capability is absent, and with `isolation_unsupported` when no driver is
enforced at all.

Only one call site currently passes `isolation: "required"`:
`packages/core/src/shell.ts:325–335`, which requires **all five** of `memoryLimit`,
`activeProcessLimit`, `timeout`, `cancellation`, `treeTermination`. PTY, MCP stdio, external
CLI, and tool paths do not call `validate` yet, so the macOS consequence below applies to
shell first and to every other kind as OB-40T/OB-40U route them through the same gate.

Windows satisfies that set in the launcher
(`packages/core/native/windows-sandbox/launcher.cs:820–831`):

- `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` — tree termination.
- `JOB_OBJECT_LIMIT_PROCESS_MEMORY` + `ProcessMemoryLimit` — **per-process** commit ceiling.
- `JOB_OBJECT_LIMIT_ACTIVE_PROCESS` + `ActiveProcessLimit` — **per-job** process count.
- Wall clock and cancel file inside the launcher — timeout and cancellation.

## 2. Two corrections to the OB-40Q record

1. **Memory is not a tree guarantee on Windows either.** `JOB_OBJECT_LIMIT_PROCESS_MEMORY`
   bounds each process, not the sum of the job. OB-40Q described macOS as weaker because
   `RLIMIT_AS` is per process; that comparison was wrong, and it matters because it changes
   the fix from "add tree accounting" to "match per-process semantics, then decide whether a
   tree ceiling is required at all".
2. **Process count is a real parity gap.** `JOB_OBJECT_LIMIT_ACTIVE_PROCESS` counts processes
   in the job and refuses creation at the limit; the reported Windows evidence is error 1816
   (`ERROR_NOT_ENOUGH_QUOTA`). macOS has no equivalent object, so this is the one capability
   where no Seatbelt design can match Windows.

## 3. Classification

States: **Verified enforced** (live-tested on this machine), **Available but unverified**
(mechanism exists, no evidence on this project), **Unsupported** (platform cannot provide it),
**Unavailable** (not implemented in this build).

| Mandatory capability | Windows | macOS (Seatbelt launcher design) |
|---|---|---|
| Workload memory isolation | **Verified enforced** — 64 MB process ceiling killed an allocating workload at 63 MB peak | **Available but unverified** — `RLIMIT_AS`/`RLIMIT_DATA` per process; not equivalent to a commit limit, and `RLIMIT_RSS` is unimplemented. Must be measured (MAC-13) before the driver reports the capability |
| Workload process-count limits | **Verified enforced** — job limit, creation denied with 1816 | **Unsupported** — no per-tree object; `RLIMIT_NPROC` is per user, not per execution |
| Execution timeout | **Verified enforced** — exit 124 | **Available but unverified** — launcher wall clock, same design as Windows |
| Cancellation | **Verified enforced** — exit 125 | **Available but unverified** — cancel file polled by the launcher |
| Complete process-tree termination | **Verified enforced** — job kill; no surviving descendants observed | **Unsupported** — process group only; a descendant that calls `setsid` leaves the group, and an orphan reparented to `launchd` is unreachable (see `03-process-supervision.md`) |
| Filesystem confinement | **Verified enforced** — AppContainer ACLs, allow/deny self-test | **Available but unverified** — deny-default SBPL with real-path resolution |
| Credential isolation | **Verified enforced** — `ProcessEnvironment.forChild` allowlist, secret-shape refusal | **Available but unverified** — same gateway-side environment source; the launcher must own the child environment |
| Network denial | **Available but unverified** — the AppContainer is created without `internetClient`; a denial test has never run | **Available but unverified** — `(deny network*)` in the profile |
| Policy revocation | **Verified enforced** — revoking terminates the live job | **Available but unverified** — gateway-side terminate, so it inherits the tree-termination gap |

Not in the mandatory set but recorded: network destination filtering is `Unsupported` on both
platforms (`networkDestination: false`), and CPU rate is `Unsupported` on both
(`cpuRate: false`).

## 4. Why the two gaps are not test gaps

The gaps are properties of the platform, not of missing evidence:

- A process group is an integer shared by cooperating processes. `setsid(2)` is available to
  any descendant that is not a process-group leader, and it succeeds without any privilege.
  Nothing in Seatbelt authorizes or denies `setsid`, and macOS has no subreaper to adopt an
  orphaned descendant, so a supervisor cannot enumerate what it can no longer see.
- There is no kernel object that counts the processes of one execution on macOS. The
  candidates each fail the requirement: `RLIMIT_NPROC` is per user (applying it would throttle
  the user's own session, not one workload), Endpoint Security `AUTH_EXEC` can deny `exec` but
  needs an Apple-granted entitlement and a root daemon, and `launchd` job resource limits are
  rlimits again.

Running MAC-01…MAC-14 would confirm this; it cannot change it. That is why the mechanism
verdict does not wait on hardware.

## 5. What a downgrade would look like, and why it is refused

A downgrade is any of: deleting `activeProcessLimit` from the shell requirement set, treating
`treeTermination` as satisfied by a process group, or letting the macOS driver report a
capability `true` without a passing self-test.

This package refuses all three. The distinction that matters:

- **Refused:** changing the required set inside the sandbox layer because macOS cannot meet it.
- **Permitted, but not by this package:** a product decision that defines an explicitly
  reduced macOS tier, discloses it in readiness, audit, and UI, and is approved by the owner of
  the security contract. That is `06-decision-and-next-package.md` §4 option B.

## 6. Contract consequences if a reduced macOS tier is approved

Design only; nothing below is implemented.

- `FilesystemIsolation.Driver` would need a `"macos-seatbelt"` member (the union currently
  offers `"macos-app-sandbox"`, which no code implements).
- `Capabilities` would stay a driver report, not a platform assumption.
- `SandboxDriver.probe()` derives `process: supported` from `treeTermination` alone
  (`packages/core/src/sandbox/driver.ts`). Under a reduced tier that derivation must become an
  explicit per-tier answer, or a project with a read-only policy would silently lift its shell
  refusal on macOS while the tree guarantee is absent.
- The audit record must carry the tier, so a macOS execution is never logged as equivalent to
  a Windows one.
