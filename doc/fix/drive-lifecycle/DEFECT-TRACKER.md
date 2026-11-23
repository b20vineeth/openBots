# Consolidated defect tracker — Windows sandbox drive lifecycle and runtime stabilization

Work package: OpenBots P0, branch `fix/OB-sandbox-drive-lifecycle`, base `origin/main@81e6eff9`.
Status legend: **Fixed** = implementation and tests complete and verified on this host; **Baseline** = pre-existing and
reproduced against unmodified `origin/main`; **Open** = not fixed in this work package.

| ID | Severity | Defect | Root cause | Fix | Regression test | Status |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | P0 | A mapped drive is leaked when a confined PowerShell execution exits before the completion fiber takes ownership | The `Effect.ensuring` that released the mapping was attached only to the forked completion fiber | `shell.ts` wraps the post-mapping body in an outer `Effect.ensuring` with a synchronous handoff flag | `tool-shell.test.ts` → *early exit* (6 cases) | Fixed |
| D2 | P0 | A mapping to a deleted directory is never unmapped (`W:`–`Z:`, `DriveNotFoundException`) | `release`/`reconcile` required `host.verify()`, which resolves through the filesystem and fails once the target is gone | Textual drive-table check as an evidence-preserving fallback in both paths | `sandbox-drive.test.ts` → *deleted-target release*, *legacy residue* | Fixed |
| D3 | P1 | Legacy `openbots-core-test-*` / `ob40-ancestor-*` residue is never recognised | `abandoned()` matched only `openbots-tool-` plus a six-character suffix | Explicit OpenBots scratch prefixes, per-user temp root, missing target only | `sandbox-drive.test.ts` → *reclaims legacy mappings whose target was deleted* | Fixed |
| D4 | P1 | A long-lived backend never reclaims a letter leaked after its first command | `reconcile()` ran once per process (`let reconciled`) | Forced startup pass plus a 5 s-throttled request-path pass | `sandbox-drive-lifecycle.test.ts` → *application restart*, *cancelled execution* | Fixed |
| D5 | P1 | No ownership record ties a leaked letter to an execution | Ledger stored only `drive`, `directory`, `pid` | `executionId`/`workspaceId`/`sessionId` recorded and passed from `shell.ts` | `sandbox-drive.test.ts` → *records the execution, workspace and session* | Fixed |
| D6 | P1 | Every `tool-shell.test.ts` sandbox case times out at 120 s (cmd and PowerShell) | `ChangeSet.reconcile` ran `git status` over the repository discovered by walking up from the project; `C:\Users\Vineeth\.git` exists, so each scratch project scanned the whole home directory (~55 s per command) | `Git.changes.status` accepts a pathspec scope; `ChangeSet.reconcile` scopes to the project, refuses to attribute outside it, and maps worktree-relative paths to project-relative ones | `tool-shell.test.ts` → sandbox suite (24 cases) plus the A/B measurement in `REPORT.md` §6.2 | Fixed |
| D7 | P1 | Sub-directory projects double-count changes because Git reports worktree-relative paths | `reconcile` compared worktree-relative change paths against project-relative session keys | `local()` converts change paths to project-relative before comparison and recording | covered by D6 suite and `ChangeSet` consumers | Fixed |
| D8 | P1 | Abandoned `openbots-cli.exe serve` processes survive their application | The fixture keeps the profile on `close()` for `restart()`; a killed run never reaches `dispose()`; the service outlives its parent by design and nothing distinguished an orphan from an active run | `process/lifecycle.ts` registry (pid + OS start + parent identity + image root) and `profiles.ts` sweep that stops a service only when its image lives inside the profile and its parent is gone | `process-lifecycle.test.ts` (8), `profiles.test.ts` (10) | Fixed |
| D9 | P2 | Nine `openbots-settings-e2e-*` profiles (≈1.1 GB) accumulated | Same as D8, plus no age-bounded reclaim path for profiles | `sweepProfiles`: ownership evidence (fixture service files or a staged CLI image), parent-aware orphan detection, 24 h age bound, per-pass limit, single-attempt removal | `profiles.test.ts` → *orphan stop*, *staged-CLI ownership*, *name-only impostor*, *recent profile* | Fixed |
| D10 | P1 | A previous manual cleanup deleted unattributed `M:`–`V:` mappings | Absence of a referencing process was treated as proof of ownership | Unattributed mappings are reported and never removed; legacy recovery requires a verifiable record; failed verification preserves the resource; every pass reports what it reclaimed | `sandbox-drive.test.ts` → *ownership protection* (5 cases) | Fixed |
| D11 | P2 | A scratch janitor could delete a user's directory | Directory-name shape alone was the ownership test | Name **and** per-user temp root **and** absence of the target **and** no mapping or ledger reference **and** age | `sandbox-drive.test.ts` → *sweeps only expired OpenBots scratch*, *keeps an unattributed mapping …* | Fixed |
| D12 | P2 | The profile sweep's `limit` was applied before the prefix filter | `entries.slice(0, limit)` ran before the name filter, so unrelated temp entries consumed the budget and no profile was examined | Filter to profile candidates first, then bound | `profiles.test.ts` (the sweep is exercised with 9+ sibling entries) | Fixed |
| D13 | P0 | `bun run test:security` reports 19 failures in PowerShell approval cases | Pre-existing: the runner's `PATH` resolves the shell to `cmd.exe`, and the `Change set:` notice is appended to those results | Not in scope; reproduced against unmodified `origin/main` code | A/B in `REPORT.md` §7 (8/8 identical failures) | Baseline |
| D14 | P2 | `bunx oxlint` aborts before scanning | Native allocator failure (`Insufficient memory to create fixed-size allocator pool`) on this host | Cannot be fixed in the repository; typecheck, namespace and ast-grep gates pass | n/a | Open (host blocker) |
| D15 | P2 | `P0-3` packaged-desktop acceptance and junction-escape acceptance remain unrun | Documented in `docs/issues/P0-3-windows-shell-confinement.md` | Not in scope for this work package | n/a | Open (pre-existing) |
| D16 | P1 | The two new desktop files carried 35 anti-slop diagnostics, so `bun run lint:changed origin/main` failed | `require-readable-spacing` wants blank lines before `if`/`return` and around multiline bindings; a conditional empty-object spread and a second registration parser also violated the rules | Spacing corrected; the profile sweeper now reuses `readRegistration` from the harness support module instead of parsing the file again | `lint:changed`: **0 problems in 0 of 2 changed files** | Fixed |


## WP-R02 defect mapping (SB-01 … SB-14)

| ID | WP-R02 defect | Where it is addressed | Verified state |
| --- | --- | --- | --- |
| SB-01 | Drive ownership inconsistencies | D5 attribution (`executionId`/`workspaceId`/`sessionId`), D10 ownership protection | **PASS** — ledger attribution test + 5 protection cases |
| SB-02 | Abandoned drive mappings | D2 deleted-target fallback, D3 legacy prefixes, D4 periodic reconcile | **PASS** — lifecycle matrix (kill/restart/timeout) |
| SB-03 | Stale sandbox profiles | D9 `sweepProfiles` with ownership evidence and age bound | **PASS** — 10/10 profile cases |
| SB-04 | Orphaned OpenBots CLI processes | D8 `process/lifecycle.ts` registry + profile sweep | **PASS** — 8 lifecycle cases incl. PID reuse and foreign image |
| SB-05 | Termination during application shutdown | Parent-identity retention, startup sweep, launcher job close | **PARTIAL** — kill during shutdown not exercised |
| SB-06 | Cleanup after cancellation | D1 outer finalizer, launcher job cancellation | **PASS** — 6 early-exit cases + cancellation case |
| SB-07 | Crash recovery | Ledger + reconcile + profile sweep | **PASS** — 20/20 real crash cycles |
| SB-08 | Windows junction escape | Existing reparse-point rejection + canonical containment | **PASS** — junction case; enforcement code unchanged |
| SB-09 | Symlink / path traversal | Existing canonical containment and reparse checks | **PASS** with 2 declared symlink skips (external approval) |
| SB-10 | Packaged application enforcement | Packaged build and acceptance | **BLOCKED** — see `PACKAGED-SECURITY-REPORT.md` |
| SB-11 | Concurrent sandbox conflicts | Drive lock, per-execution ledger, independent release | **PASS** for 2 concurrent executions; 20-scenario target NOT RUN |
| SB-12 | Smart App Control compatibility | `launcher_blocked` classification and message; signing documented | **PARTIAL** — this host is not blocked; unsigned artifact confirmed; packaged proof BLOCKED |
| SB-13 | Unauthorized project filesystem access | Existing authorization and containment | **PASS** — 17 escape cases + 8 authorization cases |
| SB-14 | Security audit and evidence | Existing audit pipeline; this work package adds reports | **PARTIAL** — audit records not separately asserted in this run |

## Verification status per defect group

| Group | Defects | Evidence |
| --- | --- | --- |
| Drive lifetime and recovery | D1–D5, D10, D11 | `sandbox-drive.test.ts` 31 pass / 94 assertions; early-exit suite 6 pass; lifecycle matrix 11 pass / 65 assertions |
| Shell execution timeouts | D6, D7 | `tool-shell.test.ts` 24/24 sandboxed cases in 45.9 s, down from 120 s timeouts; A/B on unmodified `origin/main` code |
| Process and resource ownership | D8, D9, D12, D16 | `process-lifecycle.test.ts` 8 pass; `profiles.test.ts` 10 pass; real cleanup 9 → 7 profiles, 2 services stopped |
| Baseline and host blockers | D13, D14, D15 | Security A/B 8/8 identical failures; oxlint allocator panic reproduced with `--threads 1` |
