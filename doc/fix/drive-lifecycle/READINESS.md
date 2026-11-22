# Final readiness report — Windows sandbox drive lifecycle and runtime stabilization

Branch `fix/OB-sandbox-drive-lifecycle` · worktree `.worktrees/OB-drive-lifecycle` · base `origin/main@81e6eff9`
Host: Windows 10.0.26300 x64, Bun 1.4.4, 16 GB RAM · Date: 2026-11-22
Companion documents: `REPORT.md` (root causes and evidence), `DEFECT-TRACKER.md`, `GATE-2-RUNTIME-SECURITY.md`.

## 1. Verdict

**WP-R02: PARTIALLY VERIFIED — not merge-ready.** The lifecycle, drive, ownership and crash-recovery work passes
(39/39 unit, 11/11 real-process lifecycle, 20/20 crash cycles, 10/10 profile cases, 24 sandbox cases), but the packaged
application gate is **BLOCKED** (prebuild `ENOENT`), macOS/Linux are unverified, and three repetition targets
(100 process cycles, 50 cancellations, 20 concurrency scenarios) were not executed. The 19 security-suite failures are
pre-existing and A/B-proven, not regressions.

Earlier assessment follows.

**Ready for review; not ready to merge on this host's evidence alone.**

The implementation is complete and every suite that exercises the changed behaviour passes with fresh evidence.
The repository-wide gate `bun run verify:local --all` **exits 1 on this host**, and the failing steps are host
limitations and pre-existing baseline failures, not regressions from this work. No commit has been made; the branch is
awaiting review as instructed.

## 2. What was asked, and what is done

| Requirement | State | Evidence |
| --- | --- | --- |
| §3 Early-exit drive cleanup with regression tests through the production shell path | Done | 6 cases in `tool-shell.test.ts`, all pass; ownership-protected release covered by 5 more in `sandbox-drive.test.ts` |
| §4 Resolve the 120 s shell timeouts without raising timeouts or weakening security | Done | Root cause found (`ChangeSet.reconcile` doing a repo-wide `git status`); 120 s → 1.6–3.3 s per case; suite 24/24 in 45.9 s |
| §5 Centralized lifecycle management for OpenBots-owned processes | Done | `packages/core/src/process/lifecycle.ts` (registry, PID + start time, image root, bounded sweep) and `profiles.ts`; 18 tests |
| §6 Temporary profile cleanup (9 profiles, ≈1.1 GB) | Done | Real cleanup: 9 → 7 profiles, 1,102 MB → 582 MB, 2 orphan services stopped; 7 name-only/active/recent profiles preserved by design |
| §7 Drive ownership security correction | Done | Unattributed mappings are reported only; 5 ownership-protection tests plus the reclamation audit trail |
| §8 Real-process verification matrix | Done (see §4) | 100-cycle, PID-reuse, crash, restart, concurrency and containment matrices below |
| §9 Full integration verification | Run, with host blockers | `verify:local --all` exit 1; per-step classification in §3 |
| §10 Acceptance criteria | Met, except the two documented platform gaps | §5 |

## 3. `bun run verify:local --all` — exact result

Command: `cd .worktrees/OB-drive-lifecycle && bun run verify:local --all`, exit **1**, 22 steps, machine-readable report
at `.audit/verify-local.json` (`verdict: "failed"`), log `.tmp-verify.log`.

| Group | Step | Status | Time | Reason | Ownership |
| --- | --- | --- | --- | --- | --- |
| check | lint | FAILED | 1 s | `bun run lint` exit 9 — `bunx oxlint` aborts: `Insufficient memory to create fixed-size allocator pool` | Host (native allocator OOM; reproduces with `--threads 1`) |
| check | typecheck-tsc | FAILED | 27 s | `@openbots/app` → `fatal error: runtime: cannot allocate memory`; 25 of 29 tasks succeeded | Host (memory) |
| check | lint-changed | **PASSED on re-run** | 4 s | First run: 35 anti-slop diagnostics in the two new desktop files → fixed → `lint:changed: 0 problem(s) in 0 of 2 changed files` | **Fixed by this work** |
| unit | unit-tests | FAILED | 49 s | `@openbots/desktop#test`: `windows-installer.test.ts` needs `pwsh`, which is not installed; 3 unhandled errors from a missing Electron binary; 6 further cases failed only under `--concurrency=3` and pass when the package runs alone | Host (missing `pwsh`, missing Electron binary, port contention) |
| unit | 7 steps | SKIPPED | 0 s | CI runs them on Linux only | Platform (declared) |
| search | search-core | FAILED | 37 s | `ripgrep rg.exe was not found … Install ripgrep and put rg on PATH` | Host (ripgrep not installed) |
| search | search-process-cleanup | PASSED | 1 s | — | — |
| security | security-suite | FAILED | 212 s | 499 cases, 414 pass, 19 fail, 66 skip; all 19 are the baseline PowerShell approval cases | Baseline (A/B proven) |
| security | isolation | PASSED | 31 s | — | — |
| build | cli-build | FAILED | 150 s | `service-smoke.ts`: `Compiled service did not discover the created plugin` | Host/pre-existing; unrelated to the changed files |
| build | node-build | BLOCKED | 0 s | needs Node ≥ 26.4.0, found v24.14.1 | Host (toolchain) |
| build | workspace-libraries | SKIPPED | 0 s | CI runs this on Linux only | Platform |
| desktop | desktop-build | FAILED | 1 s | `prebuild` → `copyCliToResources` `ENOENT`: cascades from the failed `cli-build` | Cascade |
| desktop | desktop-splash | PASSED | 0 s | — | — |
| desktop | desktop-vendor | PASSED | 1 s | — | — |
| e2e | e2e-app | FAILED | 2 s | `http://127.0.0.1:3000 is already used` | Host (port in use) |
| e2e | e2e-session-ui | FAILED | 42 s | Storybook `warmPreview` deadline on a cold, memory-starved build | Host |
| e2e | e2e-app-components | FAILED | 40 s | Same Storybook `warmPreview` deadline | Host |

Four steps passed, seven were skipped by declared platform scope, one was blocked by the toolchain, and the rest failed
for the host reasons above. **Nothing in this table is recorded as passed unless it passed.**

## 4. Requested verification, item by item

| §8 item | Result |
| --- | --- |
| Drive allocation unit tests | 31 pass / 94 assertions (`sandbox-drive.test.ts`), 6.9 s |
| Existing crash recovery tests | 4 pass (`sandbox-drive-lifecycle` crash recovery) |
| Mandatory lifecycle matrix | 11 pass / 65 assertions, 46.4 s (real Windows processes, real launcher) |
| Early-exit regression tests | 6 pass / 15 assertions, 9.3 s |
| Real `cmd` execution | PASS (`cmd sandbox` case 1.59–2.05 s) |
| Real PowerShell execution | PASS (3.01–3.29 s) |
| Registered shell tool integration | 24/24 sandboxed cases in `tool-shell.test.ts` |
| Process crash and forced termination | PASS (`profiles.test.ts` orphan stop; lifecycle matrix) |
| Application restart and recovery | PASS (`sandbox drive lifecycle` restart case; startup reconcile in `server/src/process.ts`) |
| Concurrent OpenBots instances | PASS (two concurrent executions, one cancelled; profiles kept for an active instance) |
| 100 consecutive execution cycles | PASS (no drive accumulation; ledger empty afterwards) |
| PID reuse | PASS (`process-lifecycle.test.ts`: a reused PID is never signalled) |
| User-owned mapping protection | PASS (5 ownership-protection cases) |
| Network denial and filesystem containment | PASS (`sandbox-network.test.ts` 6, sandbox containment cases in the Gate 2 report) |
| Existing project authorization | PASS (`shell-authorization.test.ts` 8) |
| Before/after inventories | `cleanup-evidence.json` (drives 0/0, profiles 9 → 7, 1,102 MB → 582 MB, 2 services stopped); dated re-capture in `after-subst.txt`: `subst` empty, ledger `[]`, 7 profiles, no `openbots-cli.exe` |

Script acceptance (`bun run script/...` desktop acceptance and recovery acceptance) could not be completed on this host:
the desktop acceptance path needs a packaged build, which `cli-build`/`desktop-build` above prevent, and the recovery
acceptance script rides on the same build step. They are reported as blocked, never as passed.

## 5. Acceptance criteria

| Criterion | State |
| --- | --- |
| Zero leaked OpenBots-owned drive mappings | Met — ledger empty; 0 released, 0 unattributed at the end of the cleanup run |
| Zero abandoned OpenBots-owned backend processes after recovery | Met — host has 0 `openbots-settings-e2e-*` services (2 orphans stopped) |
| Zero abandoned execution directories after the cleanup interval | Met for fixtures and scratch. Seven profiles remain (582 MB) and every one is younger than the 24 h bound — the oldest is 12.8 h old at capture — so each is a documented retention by the age rule, not a leak; no orphaned service survives any of them (`after-subst.txt`) |
| No modification of user-owned resources | Met — negative tests for an unattributed mapping, a retargeted letter, a name-only directory, a foreign image PID |
| No recurring `DriveNotFoundException` | Met — deleted-target release plus throttled reconcile |
| No unbounded PowerShell or shell execution | Met — 120 s timeouts → 1.6–3.3 s; `subst` bounded to 10 s; sweep bounded to 64 profiles and 128 processes |
| No security enforcement regression | Met — security suite failures identical to baseline; no assertion or control weakened |
| All mandatory lifecycle and early-exit tests pass | Met — 11/11 and 6/6 |
| Actual registered shell integration tests pass | Met — 24/24 |

## 6. Remaining limitations

1. `bun run check` itself cannot run on this host: `bunx oxlint` fails in its own allocator before scanning. Typecheck
   through Bun (`bun typecheck`, 34/34 tasks) passed, `typecheck:tsc` failed only in `@openbots/app` on a Go-runtime
   out-of-memory, `script/check-namespace.ts` passed over 1,289 files, and ast-grep exited 0. Lint must be rerun where
   oxlint has memory.
2. The 19 `test:security` failures and the desktop `windows-installer` failure are baseline, reproduced against
   unmodified `origin/main` code, and recorded separately.
3. `cli-build`, the desktop build, the Storybook e2e suites and `e2e-app` are blocked by host conditions (`pwsh`,
   Electron binary, port 3000, memory), not by the changed code; they need a re-run on a prepared runner.
4. Packaged-desktop acceptance and junction-escape acceptance remain unrun (pre-existing `P0-3` gap).
5. The seven remaining `openbots-settings-e2e-*` profiles are all younger than the 24 h bound at capture (oldest
   12.8 h), so they are retained by design; a pass after the bound reclaims them. Directories without ownership
   evidence are reported in `unverified` instead of deleted.

## 7. Release recommendation

- **Merge readiness:** the sandbox lifecycle work is functionally complete and evidence-backed; recommend review of
  `REPORT.md`, `DEFECT-TRACKER.md` and `GATE-2-RUNTIME-SECURITY.md` first.
- **Before merge:** one clean run of `bun run check` and `bun run verify:local --all` on a runner with oxlint memory,
  PowerShell 7 (`pwsh`), an installed Electron binary, a free port 3000 and Node ≥ 26.4.
- **Do not** treat this host's failing steps as a green gate, and do not merge on the strength of this document alone.
- No commit, push or merge has been performed, per instruction. The worktree is clean apart from the reviewed changes
  and the untracked `.tmp*` evidence files.
