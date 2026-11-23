# Security defect tracker — WP-R09C

Branch `fix/OB-security-sandbox`, base `origin/main@ba106609`. Host: Windows 11 x64, Windows PowerShell 5.1,
no `pwsh` 7, no macOS. Captured 2026-11-23.

Status: **Fixed** = changed and re-verified here; **Verified** = behaviour observed with the command cited;
**Open** = reproduces or provably absent; **Blocked** = cannot be exercised on this host.

## S-series — this work package

| ID | Defect | Root cause | Fix | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| S1 | A fresh development tree refused **every** confined command: `AppContainer launcher is not verified: launcher_missing` | The launcher (`packages/core/native/windows-sandbox/bin/`, git-ignored) is a build artifact; nothing in the test/dev path builds it. The refusal itself is correct (fail closed) | Built with the documented `bun run --cwd packages/core build:sandbox-launcher` (in-box `csc`, manifest written for the exact bytes). No product code change; the prerequisite is now recorded | Security suite 40 → 0 failures after the build; ST-36 | **Resolved by provisioning** (documented) |
| S2 | **The sandbox executed a different command than the one authorized**: PowerShell arrived with its quotes stripped (`$value = "hello"` ran as `$value = hello`) | `launcher.cs` treated `powershell.exe`/`pwsh.exe` as raw-text interpreters and appended `-Command`'s argument verbatim, so PowerShell's own parser consumed the quotes. Permission is decided on the original text | `IsCommandInterpreter` now covers only `cmd.exe`; PowerShell's `-Command` argument is quoted with the CRT rules the launcher already implements | 20/20 live PowerShell cases; `sandbox-argument-quoting.test.ts` 5/5; security suite PASS | **Fixed** |
| S3 | The change-set advisory replaced the command's own output (`content[0]`), breaking exact-output contracts | The warning was concatenated onto `output.output` | Warning travels as an optional `warning` field and is published as its own content block; command output untouched | shell suite 140 cases, 0 fail | **Fixed** |

Rejected alternative for S2: `-EncodedCommand` preserves the text but PowerShell 5.1 serialises progress and
information streams as CLIXML on a redirected stderr, which arrives inside the command's output. Verified by
direct experiment (`-OutputFormat Text` does not change it).

## SEC-series — requirement map (§3)

| ID | Requirement | State |
| --- | --- | --- |
| SEC-01 | Windows sandbox drive mapping | Verified — `sandbox-drive*.test.ts` 46/46 with real `subst`; no leftover mappings |
| SEC-02 | Drive ownership and lifecycle | Verified — ledger allocation under lock, ownership by pid + start time + target, idempotent release, reconcile on start |
| SEC-03 | Process ownership validation | Verified — `process-lifecycle` + profile sweep (image path + start time, never name) |
| SEC-04 | Smart App Control compatibility | **Open/Blocked** — launcher unsigned; refusal path verified (S1), SAC decision itself not exercised; signing is WP-13 |
| SEC-05 | Project-scoped authorization | Verified — `project-scope*.test.ts` 15 cases in the isolation suite |
| SEC-06 | Removed project execution prevention | Verified — `project-scope-lifecycle.test.ts` |
| SEC-07 | Filesystem isolation | Verified — `file-access-escape` 17, `file-access-path` 20 |
| SEC-08 | Symlink / junction protection | Verified — escape cases through FileAccess canonical resolution |
| SEC-09 | Network access restrictions | Verified — `sandbox-network.test.ts` |
| SEC-10 | Subprocess restrictions | Verified — `shell-authorization` + launcher confinement; S2 closed an argument-rewriting hole |
| SEC-11 | Crash recovery | Verified (unit) — drive/profile/process reconcile; no live crash campaign |
| SEC-12 | Cancellation and cleanup | Verified (unit) — watchdog, cleanup, retention suites |
| SEC-13 | Concurrent execution isolation | Verified — isolation suite 30 cases |
| SEC-14 | Secure credential access | Verified — credentials 33, secrets-ipc 25 |
| SEC-15 | Security audit and redaction | Verified — `permission-audit`, `secret-surfaces` |
| SEC-16 | macOS sandbox verification | **Blocked** — no host |
| SEC-17 | Permission management | Verified — permissions 144 cases |
| SEC-18 | Packaged application security | **Blocked** — packaged enforcement matrix not re-run |
| SEC-19 | Future extension security readiness | **Not implemented** — no extension runtime exists yet; no new interfaces invented here |
| SEC-20 | Security regression testing | Verified — suite green; 66 declared skips, none counted as passes |

## Pre-existing failures found and classified (§21)

| Failure | Classification | Release impact |
| --- | --- | --- |
| `e2e/permission` "renders a pending terminal approval…" expects `data-state="approved"`, receives `completed` | **Pre-existing**: reproduced with this branch's changes stashed, so unmodified sources fail it identically. The card transitions `executing → completed` before the assertion observes `approved` | Test contract/timing, not security enforcement. Needs an owner decision: observe the settled state, or make `approved` observable |
| 40 security-suite failures on a fresh tree | S1 (missing launcher) — not a code defect | None once provisioned; fail-closed behaviour was correct |
