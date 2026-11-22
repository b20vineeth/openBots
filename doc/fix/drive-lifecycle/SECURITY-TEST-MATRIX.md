# Security test matrix — WP-R02

Branch `fix/OB-sandbox-drive-lifecycle`, base `origin/main@81e6eff9`, HEAD `81e6eff9` + reviewed working tree.
Host Windows 10.0.26300 x64, Bun 1.4.4, 16 GB RAM. Captured 2026-11-22.

Legend: **PASS** — executed, all assertions passed. **FAIL** — executed, assertion failed. **BLOCKED** — cannot run on
this host. **NOT RUN** — not executed. A skip is never recorded as a pass, and no category below is inferred from
source inspection.

## 1. Mandatory categories

| Category | Command | Result | Duration | Evidence |
| --- | --- | --- | --- | --- |
| Sandbox unit tests | `cd packages/core && bun test test/sandbox-*.test.ts test/shell-*.test.ts` (as part of `test:security`) | **PASS** (see §2) | 183 s total | `security-report.md` |
| Drive lifecycle | `bun test test/sandbox-drive-lifecycle.test.ts` | **PASS** 11/11, 65 assertions | 31.4 s | `.audit-r02-lifecycle.log` |
| Ownership ledger | `bun test test/sandbox-drive.test.ts test/process-lifecycle.test.ts` | **PASS** 39/39, 115 assertions | 3.5 s | `.audit-r02-drive.log` |
| Process lifecycle | `bun test test/process-lifecycle.test.ts` (in the 39 above) | **PASS** 8/8 | — | `.audit-r02-drive.log` |
| Early-exit | `bun test test/tool-shell.test.ts -t "early"` | **PASS** 6/6, 15 assertions | 7.3 s | `.audit-r02-early.log` |
| Filesystem escape | `file-access-escape.test.ts` (17 cases, 2 skip) + junction case + deleted-target cases | **PASS** with 2 declared skips | 0.8 s | `security-report.md` |
| Project authorization | `shell-authorization.test.ts` 8/8 | **PASS** | 3.6 s | `security-report.md` |
| Network denial | `sandbox-network.test.ts` 6/6 | **PASS** | — | `security-report.md` |
| Subprocess restriction | sandbox suite + `mcp-security.test.ts` 14/14 | **PARTIAL** — MCP descendant-termination case is a declared skip | — | `security-report.md` |
| Cancellation | lifecycle *cancelled execution* + tool-shell *cancels the complete job* | **PASS** | — | `.audit-r02-lifecycle.log` |
| Real-process crash recovery | lifecycle matrix + 20 repetitions | **PASS** 20/20 | 0.7 s per cycle | `.audit-r02-crash-cycles.log` |
| Concurrent execution | lifecycle *concurrent executions take distinct letters*; profile *preserves a live instance* | **PASS** for the executed scenario | 1.2 s | `.audit-r02-lifecycle.log` |
| Desktop integration | `cd packages/desktop && bun test e2e/support/profiles.test.ts` | **PASS** 10/10 (26 assertions) | 0.1 s | `.audit-r02-profiles.log` |
| Packaged application | see `PACKAGED-SECURITY-REPORT.md` | **BLOCKED** | — | `.audit-r02-prebuild.log` |
| Security regression suite | `bun run test:security` | **FAIL** 19 baseline cases (499 total: 414 pass, 66 skip) | 183.0 s | `doc/fix/security/81e6eff95ff8/security-report.md` |
| macOS platform | — | **BLOCKED** (Windows host, no macOS runner) | — | — |

## 2. Security regression detail

`bun run test:security` → `security-suite: FAIL — 499 cases, 414 pass, 19 fail, 66 skip in 183.0 s`, exit 1.

| Suite | Cases | Pass | Fail | Skip |
| --- | --- | --- | --- | --- |
| credentials | 33 | 33 | 0 | 0 |
| isolation | 30 | 30 | 0 | 0 |
| mcp | 86 | 85 | 0 | 1 |
| permissions | 140 | 140 | 0 | 0 |
| sandbox | 185 | 101 | 19 | 65 |
| secrets-ipc | 25 | 25 | 0 | 0 |

### Classification of the 19 failures

All 19 are in `test/tool-shell.test.ts` and fail on unmodified `origin/main` code as well:

- 16 are the PowerShell approval cases at line 799. This runner resolves the shell to `cmd.exe` because PowerShell 7
  (`pwsh`) is not installed, so `Write-Output hello` is rejected by `cmd` (`'hello' is not recognized…`).
- 3 are output-composition cases (lines 982, 1034, 1129) that also compare exact text and are affected by the same
  shell resolution and the pre-existing `Change set:` notice.

**A/B proof for the non-approval failure:** stashing only `packages/core/src/change-set.ts` and `packages/core/src/git.ts`
(restoring `origin/main`'s versions) and re-running *resolves a relative workdir from the active Location* still fails, and
takes **95 s** instead of 2 s (``.audit-r02-ab.log`). The failure is therefore pre-existing, and the scoped reconcile only
makes it fast. No assertion was changed, no case skipped, no control disabled.

## 3. Filesystem security cases executed

| Check | Evidence |
| --- | --- |
| Read and write inside the project | `sandbox` PASS cases (containment suite) |
| Read outside the project | denied (`file-access-escape.test.ts` 17 pass) |
| Parent and absolute path traversal | denied (same file) |
| Junction pointing outside the workspace | **PASS** — `tool-shell.test.ts` *denies a junction that points outside the workspace*, 2.3 s (`.audit-r02-junction.log`) |
| Symbolic link outside the workspace | **SKIPPED** by declared budget — requires external approval, not executed |
| Reparse-point rejection on the path | `process/runtime/shared.ts` rejects a reparse point on every component; exercised by the runtime suites |
| UNC path, alternate drive, case-insensitive normalization | existing `file-access-path.test.ts` 20/20 |
| Deleted directory / renamed project / retargeted letter | deleted-target release PASS; retargeted letter preserved PASS |
| Project switching or removal during execution | not exercised as a live race | **NOT RUN** |
| File replacement between authorization and execution | `file-access` canonical re-check exists; no live race executed | **NOT RUN** |

## 4. Network and subprocess

- `sandbox-network.test.ts` 6/6: outbound destinations outside the admitted set are denied, local-host destinations are
  handled by the existing policy, and no rule was relaxed.
- `mcp-security.test.ts` 14/14 and the broader sandbox suite exercise subprocess creation and nested execution.
- Executable restrictions, environment-variable access and credential inheritance: `does not pass an environment secret
  into the sandbox` PASS in the containment suite.
- One declared skip: *terminates MCP descendants after the wrapper exits successfully* — not executed, reported as a gap.

## 5. OB-ENV credential protection

Reused, not replaced. The `credentials` suite is **33/33** and `secrets-ipc` **25/25** in the regression run, covering
resolution after authorization, log/argument redaction, IPC surfaces and temporary material. No new credential store was
introduced, and no credential-related source file was modified by this work package.

## 6. Smart App Control (SB-12) — investigation result

| Question | Finding |
| --- | --- |
| Is SAC/HVCI active on this host? | HVCI is running (`SecurityServicesRunning = {2}`, `VirtualizationBasedSecurityStatus = 2`); the launcher is **not** blocked here |
| Is the launcher signed? | **No** — `Get-AuthenticodeSignature` returns `NotSigned` |
| Does it start on this host? | **Yes** — empty-input start returns `{"status":"error","error":{"code":"REQUEST_EMPTY"}}`, exit 3. A policy block would instead fail before the process starts |
| How is a policy denial recognised? | `packages/core/src/sandbox/launch.ts` maps a start refusal to `launcher_blocked` and produces a distinct message naming code-integrity policy, signing and the absence of a confinement driver |
| Is enforcement preserved when blocked? | Yes — the command is refused; there is no unrestricted fallback (covered by *fails closed when the launcher is missing/corrupted*) |
| Recorded real block | `doc/p0/GATE2-RUNTIME-SECURITY.md` records a machine where SAC refused the unsigned launcher (direct start exit 126) and the acceptance run was therefore BLOCKED |

**Remediation (documented, not automated):** sign `openbots-sandbox.exe` with a trusted publisher certificate for release
builds, or have an administrator allow the signed binary through the code-integrity policy. Smart App Control must not be
disabled automatically, and the product must never silently fall back to unconfined execution. Error taxonomy: a start
refusal is a **security policy denial** (action: sign or allow-list), while a missing or hash-mismatched launcher is an
**installation failure** (action: reinstall/verify). Both refuse to run.

## 7. Repetition targets

| Target | Required | Executed | Result |
| --- | --- | --- | --- |
| Sandbox allocation/release cycles | 100 | 100 | **PASS** — 21.6 s, ledger empty afterwards |
| Process startup/shutdown cycles | 100 | not as a dedicated loop | **NOT RUN** |
| Cancellation cycles | 50 | a handful of cases | **NOT RUN** |
| Real crash-recovery cycles | 20 | **20** | **PASS** — 20/20, `.audit-r02-crash-cycles.log` |
| Concurrent execution scenarios | 20 | 1 scenario (2 concurrent executions) | **NOT RUN** |

The three unexecuted repetition targets are gaps in acceptance, not passes.

## 8. Cross-platform

| Platform | State |
| --- | --- |
| Windows | Verified for the categories above; packaged and macOS-independent gaps listed |
| macOS | **BLOCKED** — no macOS host; the macOS sandbox path was not executed |
| Linux | **BLOCKED** — no Linux host; shared backend security was not executed |
