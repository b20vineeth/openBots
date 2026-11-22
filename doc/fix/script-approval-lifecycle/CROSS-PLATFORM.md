# Cross-platform execution verification — WP-R03

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@397d35da`. Host Windows 10.0.26300 x64, Bun 1.4.4.
Captured 2026-11-22. Only the Windows row carries execution evidence from this work package. macOS and Linux have no
host here and are recorded as **BLOCKED**, exactly as WP-R01 and WP-R02 recorded them — this file does not infer support
for a platform nothing ran on.

## 1. Windows — executed

| Capability | State | Evidence |
| --- | --- | --- |
| Script runtime detection (Python) | **PASS** — the registered tool resolves the runtime and runs a real script | `refuses a syntax error…`, smoke case in `.r03-script.log` |
| Sandbox authorization (AppContainer launcher) | **PASS** — execution runs under the restricted token; a project write succeeds and a host-path read is denied | `reads and writes the project but not the host around it` |
| Execution cancellation | **PASS** — job cancel stops the process, reports `cancelled`, removes the shell entry and the staged file | `stops the process and reports cancelled…` (132 s, `.r03-critical.log`) |
| Timeout reporting | **PASS** (desktop) — a script outliving its deadline is reported `timed_out`, never `completed` | SCRIPT-DESKTOP-C capture |
| Child-process containment | **PASS** — a descendant started from the restricted token cannot write outside the project | `keeps a script's subprocesses inside the execution's confinement` |
| Process cleanup after cancel | **PASS** — the managed store is empty after the cancelled run | same case, `entries` assertion |
| Junction escape | **PASS** — `mklink /J` fixture created, then the sandbox denies the read | `does not follow a junction out of the project`; WP-R02 junction run |
| Credential channel | **PASS** — granted name reaches the process through the dedicated channel, host environment stays out | OB-ENV case (31 s with the WP-R02 dependency) |
| PowerShell runtimes | **BLOCKED on this host** — `pwsh` is not installed, so PowerShell approval cases resolve to `cmd.exe` and fail as baseline (D13), not as an R03 regression | WP-R02 security matrix, 16 baseline failures |
| CMD / shell path | **PASS** — the shell-surface suites execute through the configured shell | permission and tool-suites |
| Desktop application (real Electron) | **PARTIAL** — 11 scenarios / 18 captures passed on a prior commit; the packaged build for the R03 branch is blocked | `PRODUCTION-UI-EVIDENCE.md` |

Windows is therefore verified for the script path this work package owns, with two Windows-specific gaps recorded:
PowerShell runtime coverage (no `pwsh` on the host) and a packaged build of the R03 branch.

## 2. macOS — BLOCKED

No macOS host was available. Nothing in this work package ran on macOS.

| Capability | State |
| --- | --- |
| Shell and script runtime execution | **BLOCKED** — no host |
| Sandbox authorization (seatbelt/`sandbox-exec` path) | **BLOCKED** — no host |
| Cancellation and process cleanup | **BLOCKED** — no host |
| `script_execute` through the registered tool | **BLOCKED** — no host |

The macOS branches in `packages/core/src/shell`, `script/python.ts` and the launcher are compiled by `bun run typecheck`
and by the cross-platform CI job, but compilation is not execution evidence and is not reported as such.

## 3. Linux — BLOCKED

No Linux host was available. The shared backend (approval state, evidence records, `ScriptStore` sweep) is
platform-neutral code exercised only through the Windows runs above.

| Capability | State |
| --- | --- |
| Shared backend script execution | **BLOCKED** — no host |
| Sandbox authorization | **BLOCKED** — no host |
| Cancellation and cleanup | **BLOCKED** — no host |

## 4. What must run before platform support is claimed

1. `packages/core`: `bun test test/tool-script-execute.test.ts` on a macOS host and on a Linux host, unmodified.
2. The desktop script-execution suite on macOS (13 scenarios) — the same suite whose Windows run is captured in
   `PRODUCTION-UI-EVIDENCE.md`.
3. The crash-recovery spec on each platform, after A11 is resolved, because process ownership and PID reuse behave
   differently per OS.
4. A host with `pwsh` installed, to separate the 16 PowerShell approval cases from the baseline failures.

Until those exist, this work package claims **Windows only**, and any release statement must say the same.
