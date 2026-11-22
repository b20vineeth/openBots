# Gate 2 — runtime security report (sandbox drive lifecycle and process ownership)

Branch `fix/OB-sandbox-drive-lifecycle`, base `origin/main@81e6eff9`, host Windows 10.0.26300 x64, Bun 1.4.4.
This report covers only runtime security enforcement affected by, or re-exercised for, this work package.

## 1. Enforcement model (unchanged)

An agent-controlled command is confined by the packaged AppContainer launcher, whose artifact is verified by manifest
hash and a live allow/deny self-test before every sandboxed command. A command whose driver cannot be verified is
refused; there is no unrestricted fallback. The drive substitution used by confined PowerShell adds no access — it
names the same already-granted directory — and is created and removed per execution.

No enforcement code was weakened. `launch.ts`, `gateway.ts`, `driver.ts`, `windows-driver.ts` and the launcher itself
are untouched by this work package.

## 2. What this work package changed that touches runtime security

| Area | Change | Security consequence |
| --- | --- | --- |
| Drive mapping lifetime | An outer finalizer releases a mapping on every exit before the completion fiber takes ownership | A leaked letter can no longer be reused by a later execution, so a command cannot execute at a path an earlier execution mapped |
| Deleted-target release | A mapping is unmapped when the recorded directory no longer exists **and** the drive table still names it | A letter retargeted to another directory fails both checks and is never unmapped (ownership preserved) |
| Legacy scratch recognition | Recovery recognises OpenBots scratch prefixes under the per-user temp root with a missing target | A user directory, or an OpenBots-shaped directory outside the temp root, is never a reclamation candidate |
| Scratch janitor | Removes only age-expired OpenBots scratch directories no mapping or ledger entry references | Cannot reach project files, settings, credentials, chat history or a live execution's directory |
| Process ownership | `process/lifecycle.ts` terminates only a process whose OS start time matches the record, whose image lies inside the recorded root, and whose parent is gone | A reused PID, a foreign image and an active instance are never signalled; every decision is bounded |
| Profile reclamation | `profiles.ts` requires ownership evidence and stops a service only after verifying its image is inside that profile | A directory with a matching name alone is never deleted; a profile an application still drives is never touched |
| Change reconciliation | `ChangeSet.reconcile` scans only the project subtree | Removes an unbounded `git status` (a denial-of-service-ish stall on the shared event loop) without widening any read |

## 3. Containment and denial, re-verified

All cases run the **real registered shell tool** through the **verified launcher** with real `cmd.exe` and real
PowerShell; the evidence is the operating system's own denial.

| Control | Case | Result |
| --- | --- | --- |
| Workspace read | `reads an authorized workspace file through AppContainer` | PASS |
| Workspace write | `writes an authorized workspace file through AppContainer` | PASS |
| Protected read | `denies reading a protected file` | PASS |
| Protected write | `denies writing a protected file and leaves it absent` | PASS |
| Other project read | `denies reading another project's files` | PASS |
| Junction escape | `denies a junction that points outside the workspace` | PASS |
| Read-only policy | `applies a read-only policy: reads succeed and writes are denied` | PASS |
| Secret inheritance | `does not pass an environment secret into the sandbox` | PASS |
| Capability denial | `refuses to launch a command the revoked policy denies` | PASS |
| Revocation | `revoking a session terminates its running execution` | PASS |
| Timeout termination | `enforces a timeout by terminating the job` | PASS |
| Host-fired deadline | `reports the launcher timeout exit code for a host-fired deadline` | PASS |
| Cancellation | `cancels the complete job when the tool call is interrupted` | PASS |
| Independent sessions | `runs concurrent executions without sharing output or cancellation` | PASS |
| Fail-closed, missing launcher | `fails closed when the launcher is missing instead of running unrestricted` | PASS |
| Fail-closed, corrupt launcher | `fails closed when the launcher is corrupted instead of running unrestricted` | PASS |
| Drive ownership | `a pre-existing user mapping is never taken or removed` | PASS |
| Pool exhaustion | `drive-letter exhaustion is reported without touching the occupied letters` | PASS |

Plus, from this work package's early-exit suite: a denied policy, a missing working directory and an unverifiable
launcher each allocate **no** drive letter, and cancelling one of two concurrent executions releases only its own
letter.

Network admission (`sandbox-network.test.ts`, 6 pass) and shell authorization (`shell-authorization.test.ts`, 8 pass)
also pass unchanged.

## 4. New negative security tests

These exist specifically to prove that the cleanup paths cannot damage a user's resources.

| Test | Guarantee |
| --- | --- |
| *keeps an unattributed mapping whose target survives and never deletes the target* | An unrecorded mapping to a live directory is reported and left in place; its directory survives the janitor |
| *keeps a mapping whose letter now names a different directory than the ledger* | A retargeted letter is not released even when the recorded owner is dead |
| *a release never unmaps a letter another execution retargeted first* | Release cannot reach a mapping another execution now owns |
| *releasing twice is idempotent and leaves another execution's mapping alone* | A repeated finalizer is harmless and does not touch a peer's letter |
| *never signals a process that reused the recorded pid* | PID reuse cannot cause an unrelated process to be terminated |
| *never signals a process whose image is not inside the recorded directory* | Ownership is proven by image path, not by name or pid |
| *preserves the service of an instance that is still running* | Concurrent application instances keep their own services |
| *never removes a directory that merely looks like a profile* | A person's directory with our prefix and no ownership evidence is untouched |
| *never signals a registered pid whose image is outside the profile* | A stale registration cannot turn into a signal to a foreign process |
| *leaves directories that are not profiles alone* | Unrelated scratch trees are not reclamation candidates |

## 5. Security suite result and baseline classification

`bun run test:security` → 499 cases, 414 pass, **19 fail**, 66 skip (declared skip budget), 210.5 s, exit 1.

| Suite | Status | Cases | Pass | Fail | Skip |
| --- | --- | --- | --- | --- | --- |
| credentials | pass | 33 | 33 | 0 | 0 |
| isolation | pass | 30 | 30 | 0 | 0 |
| mcp | pass | 86 | 85 | 0 | 1 |
| permissions | pass | 140 | 140 | 0 | 0 |
| sandbox | fail | 185 | 101 | 19 | 65 |
| secrets-ipc | pass | 25 | 25 | 0 | 0 |

All 19 failures are `tool-shell.test.ts:799` (`PowerShell legacy/native: ordinary syntax reuses approvals`) and are
**baseline**, not regressions:

- the resolved shell is `cmd.exe` on this runner (`'hello' is not recognized…`), the environment artifact recorded in
  `docs/issues/P0-3-windows-shell-confinement.md`;
- the results carry the `Change set: …` notice that these cases compare exactly.

Proof: restoring `origin/main`'s `change-set.ts` in the same worktree reproduces the identical 8/8 failures for the
legacy PowerShell set. No assertion was changed, no test skipped, and no security control disabled to reach this
conclusion.

## 6. Residual risk

1. The drive and process subsystems are Windows-only; macOS/Linux behaviour is typechecked but not exercised here.
2. Packaged-desktop acceptance and junction-escape acceptance remain unrun (pre-existing `P0-3` gap).
3. `openbots-settings-e2e-*` profiles younger than 24 h are retained by design; they are reclaimed on a later pass.
4. The oxlint gate could not run on this host (native allocator failure), so lint-level security rules are unverified
   for this diff until it runs elsewhere.
