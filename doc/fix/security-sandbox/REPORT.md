# WP-R09C — security sandbox stabilization

Branch `fix/OB-security-sandbox`, base `origin/main@ba106609` (contains merged WP-R09A/PR #147 and PR #148).
Host: Windows 11 x64, Bun 1.4.4, Windows PowerShell 5.1, no `pwsh` 7, no macOS. Captured 2026-11-23.

**Status: PARTIAL — not VERIFIED.** On this host the security suite went from **40 failures to 0** and the
root cause of the two real defects was fixed, but the mandatory acceptance set also requires macOS
enforcement, packaged-application security, 280 stress iterations and real-application screenshot evidence
for each of the listed flows. Those are not met and are not claimed.

## 1. Prerequisites

| Check | Result |
| --- | --- |
| WP-R09A | merged (`43909072`) |
| WP-R09B | **PARTIAL** — PR #149 open, packaged/upgrade criteria unmet; this package does not depend on its code |
| `origin/main` | fetched, `ba106609` |
| `18f059db` available in main | the **commit is not an ancestor**, but its content is: WP-R09A cherry-picked it as `d74eed0b`, and `git diff origin/main 18f059db -- packages/core/src/shell packages/core/src/process` is empty |
| Isolated worktree | `.worktrees/OB-wp-r09c`, branch `fix/OB-security-sandbox` |

## 2. Architecture audit — the authoritative enforcement services

No parallel framework was introduced. The existing chain is:

| Boundary | Authority | Where |
| --- | --- | --- |
| Command preparation | `ShellAuthorize.prepare` — resolves the workdir through `FileAccess`, scans the command, authorizes external directories, asks `Permission`, then re-validates the directory after approval | `packages/core/src/shell/authorize.ts` |
| Permission decision | `Permission` (ask/allow/deny, saved rules, project scope, audit) | `packages/core/src/permission*` |
| Filesystem boundary | `FileAccess.resolve` / `authorizeExternal` (canonical paths, symlink/junction following) | `packages/core/src/file-access*` |
| Windows confinement | `windows-driver.ts` → `openbots-sandbox.exe` (AppContainer, manifest-verified: SHA-256 + version beside the binary) | `packages/core/src/filesystem/`, `native/windows-sandbox/launcher.cs` |
| Drive lifecycle | `SandboxDrive` ledger — allocation under an exclusive lock, ownership by pid + start time + target, idempotent release, reconcile-on-start | `packages/core/src/shell/drive.ts` |
| Process ownership | `ProcessLifecycle` records (serviceID, root, pid, startedAt, parentPid) | `packages/core/src/process/lifecycle.ts` |
| Credentials | keystore + OB-ENV resolution, redaction surfaces | `packages/core/src/credential/`, `packages/core/test/secret-surfaces.test.ts` |
| Audit | permission audit records, security suite evidence | `packages/core/test/permission-audit.test.ts`, `doc/fix/security/*` |

The Windows drive lifecycle, ownership ledger, crash reconciliation and fail-closed refusal described in
§5/§9/§13 are already implemented and were re-verified, not rewritten.

## 3. Root cause analysis

### S1 — a fresh tree cannot execute any confined command (P0, fail-closed)

Fresh baseline: `bun run test:security` → **503 cases, 367 pass, 40 fail, 96 skip**, every failure carrying
one message:

```
An agent-controlled command runs only inside verified confinement.
No verified confinement driver is available: the AppContainer launcher is not verified: launcher_missing
```

The driver refused to run anything rather than run it unrestricted — the correct behaviour. The launcher is
a build artifact (`packages/core/native/windows-sandbox/bin/`, git-ignored) compiled from the checked-in
`launcher.cs` by `bun run --cwd packages/core build:sandbox-launcher`, which also writes the manifest the
driver verifies. Nothing in the test or dev path builds it.

**Action:** built it with the documented script (`csc.exe` from the in-box .NET Framework, unsigned, manifest
written for the exact bytes). 21 of the 40 refusals turned into real executions; the rest exposed S2.

### S2 — the sandbox executed a different command than the one that was authorized (P0, security)

After S1, 19 shell tests failed. 16 were PowerShell cases whose output showed the command arriving with its
quotes **removed**:

```
$value = hello; Write-Output $value
        ^^^^^  PowerShell: The term 'hello' is not recognized
```

The permission decision is made on the command string (`ShellAuthorize.prepare`), but `launcher.cs` classified
`powershell.exe`/`pwsh.exe` as command interpreters and appended their arguments to the CreateProcess command
line **verbatim**. PowerShell then parses that line itself and consumed the quotes, so the executed text
differed from the approved text — an authorization/execution divergence with argument-injection potential.

**Fix:** only `cmd.exe` receives raw text (`/c` semantics). PowerShell's `-Command` argument is an ordinary
argv element and is now quoted with the CRT rules the launcher already implements, so the exact approved
string arrives at PowerShell.

**Rejected alternatives:** `-EncodedCommand` also preserves the text, but PowerShell 5.1 serialises its
progress and information streams as `#< CLIXML` on a redirected stderr, which lands inside the command's own
output (verified by experiment). `-OutputFormat Text` does not change that. `-Command` with correct argv
quoting produces clean output and keeps the audit-visible command.

**Regression coverage:** `test/sandbox-argument-quoting.test.ts` (5 cases, still pass) proves the quoting path
for `cmd`; the 20 live PowerShell cases in `test/tool-shell.test.ts` prove the approved text arrives intact.

### S3 — the change-set advisory replaced the command's output (P2, output composition)

`Change set: this command changed 1 path(s)…` was concatenated onto `output.output`, so `content[0]` was no
longer the command's output — breaking every exact-output contract and any caller that parses it.

**Fix:** the note travels as its own optional `warning` field and is published as a separate content block by
`resultMessages`. The model still sees it (the behaviour the code comments require); the command's output is
untouched.

## 4. Results

| Check | Before | After |
| --- | --- | --- |
| `bun run test:security` | 503 cases, 367 pass, **40 fail**, 96 skip — FAIL | 503 cases, **437 pass, 0 fail**, 66 skip — **PASS** (157.7 s) |
| `packages/core` shell suite (`tool-shell.test.ts`) | 140 cases, 50 pass, 40 fail | 140 cases, **77 pass, 0 fail**, 63 skip |
| PowerShell cases | 0 of 20 | **20 of 20** |
| Launcher quoting | 5 pass | 5 pass (changed path re-proven) |
| Drive lifecycle (`sandbox-drive*`) | — | **46 pass, 0 fail** (real `subst` mappings, no leftovers) |
| `packages/core` typecheck | — | clean, 2,137 files |
| `bun run check` (root) | — | **34/34 tasks, exit 0** |
| Permission e2e (real desktop app) | — | 1 failed, 5 did not run — **pre-existing**, reproduced on unmodified sources (§7) |

Suite composition after the change: credentials 33, isolation 30, mcp 85 (+1 skip), permissions 144,
sandbox 185, secrets-ipc 25 — all pass.

**One intermittent failure, recorded rather than smoothed over:** the first full run on the branch merged with
current `main` reported a single failure inside the mcp suite (436 pass / 1 fail). `test/mcp.test.ts` passes
72/72 standalone (71 pass, 1 skip), and the next full run was 437/0/66. It is a load-sensitive flake in a suite
this package does not change, not a regression from these fixes — but it is one failing run out of three and is
reported as such.

## 5. Skipped cases (66 — not counted as passes)

63 of the 66 are skips the suite itself budgets for (`skip budget 63`) and are environment-gated:
`zsh`/`bash` suites (11 + 10 + 9 + 8 + 9 + 8 + 3 + 2), two scanner-flag cases for `sh`/`zsh`, and one
SIGTERM-escalation case that is POSIX-only. The remaining 3 are the mcp suite's declared skip. No test was
skipped, weakened or deleted to get these numbers.

## 6. Security scenario mapping (§18)

| Test ID | Scenario | State here |
| --- | --- | --- |
| ST-01 / ST-02 / ST-04 | authorized / unauthorized / missing-project execution | pass — `permission*.test.ts` (144), `project-scope*.test.ts` (15), tool-shell |
| ST-03 | removed project denied | pass — `project-scope-lifecycle.test.ts` |
| ST-05…ST-08 | traversal, symlink, junction, external access | pass — `file-access-escape.test.ts` (17), `file-access-path.test.ts` (20) |
| ST-09…ST-12 | drive creation, cleanup, collision, foreign preservation | pass — `sandbox-drive*.test.ts` (46) |
| ST-13 / ST-14 | network denial / allowance | pass — `sandbox-network.test.ts` |
| ST-15…ST-18 | subprocess denial, child cleanup, foreign preservation, PID reuse | pass — `shell-authorization`, `process-lifecycle`, `e2e/support/profiles` sweep |
| ST-19 / ST-20 | cancellation, timeout cleanup | pass — `sandbox-watchdog`, `shell-cleanup`, `shell-retention` |
| ST-21…ST-23 | crash recovery, stale profile | pass — `sandbox-profile-sweep`, `process-lifecycle` |
| ST-24 / ST-25 | concurrent project/sandbox isolation | pass — `isolation` suite (30) |
| ST-26…ST-28 | credential authorization, denial, redaction | pass — credentials (33), `secret-surfaces` (9) |
| ST-29 | permission revocation during execution | unit-covered; no live scenario run |
| ST-30 | Smart App Control rejection handling | see §8 |
| ST-31 | filesystem mutation during execution | pass — `file-access-escape` mutation cases |
| ST-32 | audit verification | pass — `permission-audit.test.ts` |
| ST-33 | packaged Windows security | **BLOCKED** — packaged app security run not repeated here |
| ST-34 | macOS enforcement | **BLOCKED** — no host |
| ST-35 | startup reconciliation | pass — drive/profile/process reconcile suites |
| ST-36 | failure without unrestricted fallback | **PASS and re-proven** — the fresh-tree baseline refused every command rather than run unrestricted |

## 7. Real application

`bun run test:e2e:permission` (Electron, isolated profile, real backend, the rebuilt launcher present) ran six
scenarios. The first failed and the remaining five did not run:

```
renders a pending terminal approval in dark, light and narrow layouts, then approves it
expected data-state="approved", received "completed"
```

The card goes `executing → completed` before the assertion observes `approved`.

**This is pre-existing, not caused by this branch:** stashing the two source changes and rebuilding the
launcher reproduces the identical failure on unmodified sources. It is a test-contract/timing issue, not a
security-enforcement one — the command still ran only after approval and only inside confinement. Classified
in `DEFECT-TRACKER.md`; the remaining five scenarios are unexercised because the suite is serial.

Consequence for this work package: the real-application evidence required by §20 (project creation, denial
dialog, cancellation, violation messages, audit records, project removal, restart recovery, credential
access) is **not collected**. Unit and suite evidence is not presented as a substitute.

## 8. Smart App Control / signing

The launcher is **unsigned** on this host (`csc` output, manifest records its SHA-256). Smart App Control was
not disabled, Defender was not modified, and no policy was changed — per §6. The code path remains fail-closed:
when the launcher is absent or its manifest does not match, every command is refused with an actionable
message rather than executed unrestricted (this is exactly what the 40 baseline failures demonstrated).
Signing and notarization remain WP-13 dependencies.

## 9. Windows verification

Windows-only evidence: shell suite, security suite, drive lifecycle with real `subst`, launcher compile +
manifest, e2e. macOS: **not verified** (no host) — no equivalence is claimed.

## 10. Stress testing (§19)

**Not performed.** 0 of the 280 planned iterations were run as a timed stress campaign. The drive suites
exercise collision/recovery paths in-process and the security suite runs 503 cases, but that is not the
iteration matrix the section requires, and it is not reported as such.

## 11. Remaining risks

1. **Unsigned launcher** — Smart App Control on a consumer machine may refuse `openbots-sandbox.exe`; the
   product fails closed, so the effect is "no execution", not "unrestricted execution". Blocked on WP-13.
2. **macOS unverified** — the same guarantees are not claimed there.
3. **Packaged security not re-run** — the driver is manifest-verified, and packaging regenerates the manifest
   after signing, but this package did not re-run the packaged enforcement matrix.
4. **`ProcessLifecycle.sweep` still unwired** (carried from WP-R09B) — reclaiming parent-gone services would
   also terminate the scheduler-surviving service, so it stays wired to nothing until an authorization marker
   exists.
5. **Dev trees without the launcher cannot execute commands** — correct but sharp; the build step is
   documented in the script header and in this report, not automated into `dev`.

## 12. Modified files

| File | Change |
| --- | --- |
| `packages/core/native/windows-sandbox/launcher.cs` | `IsCommandInterpreter` limited to `cmd.exe` (S2) |
| `packages/core/src/tool/plugin/shell.ts` | change-set note moved to its own `warning` field/content block (S3) |
| `doc/fix/security-sandbox/REPORT.md`, `DEFECT-TRACKER.md` | this record |
| `doc/fix/repository-consolidation/TRACKER.md` | WP-R09C row |
| `doc/fix/security/ba10660907c7/` | suite evidence (report + raw JUnit) for the passing run |

`packages/core/src/shell/select.ts` was changed during the investigation and reverted: the final fix belongs in
the launcher, not in the shell invocation.

## 13. Acceptance (§24)

| Criterion | State |
| --- | --- |
| Mandatory security restrictions enforced | **yes on Windows** — 437 security cases pass, confinement required |
| Unauthorized filesystem access prevented | yes — escape/path suites |
| Unauthorized network access prevented | yes — sandbox-network suite |
| Unauthorized subprocess execution prevented | yes — shell-authorization + launcher refusal |
| Project authorization enforced at runtime | yes — project-scope suites in the server |
| Credentials protected | yes — credential + secret-surface suites |
| Sandbox resources safely reclaimed | yes — drive/profile/process reconcile suites |
| Foreign processes and resources unaffected | yes — ownership rules, drive ledger |
| Cancellation and crash recovery succeed | unit-covered; not exercised as live stress |
| Mandatory security tests pass | **yes** — 0 failures |
| Required platform verification complete | **no** — macOS blocked |
| No unresolved P0 security vulnerabilities | **none found in this scope**, with §11's open items |

**Decision: PARTIAL.** The suite is green and the authorization/execution divergence is fixed, but macOS,
packaged security, the 280-iteration stress matrix and per-flow real-application evidence are outstanding.
WP-R09D must not start until those are met or the user accepts them as deferred.
