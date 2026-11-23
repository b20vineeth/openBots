# OpenBots core platform — consolidated implementation tracker

One tracker for every work package in the core-platform completion phase. Statuses are
`NOT STARTED · AUDITED · IN PROGRESS · IMPLEMENTED · VERIFICATION PENDING · VERIFIED · BLOCKED · DEFERRED`.
`IMPLEMENTED` never means `VERIFIED`; a row becomes `VERIFIED` only with the execution evidence named in
its own row.

Last updated: WP-R09A re-verification (branch `fix/OB-r09a-verified-baseline`, base `origin/main` `03ace4c6`,
which contains the merged PRs #154–#159). The re-verification record is in `REPORT.md`; the sections below
from WP-R09B onward still describe their own branches and bases.

## Work package summary

| Seq | WP | Scope | Status | Blocker / next action |
| --- | --- | --- | --- | --- |
| 01 | WP-R09A | Repository consolidation | IMPLEMENTED — baseline green except one stale recorded AI fixture and host `pwsh`/`rg` provisioning | Re-record the ElevenLabs fixture with live keys; install `pwsh` + `rg` on the verification host (`REPORT.md` §7) |
| 02 | WP-R09B | Desktop runtime stabilization | VERIFICATION PENDING | Fixed: local CLI staging (B1), benchmark registration (B2). Verified on Windows dev build: 14/14 launches, bounded quit, no orphans, packaged artifact built. Blocked: packaged launch (`pwsh`), installer/upgrade, macOS, 146/160 stress iterations — `doc/fix/desktop-runtime/REPORT.md` §13 |
| 03 | WP-R09C | Security sandbox | VERIFICATION PENDING | Merged as `f0ece921` (PR #150). Fixed: the sandbox executed a quote-stripped PowerShell command, and the change-set note replaced command output. Suite 503/437 pass/0 fail. Open: macOS, packaged security, 280-iteration stress, real-app evidence (permission e2e is pre-existing red) — `doc/fix/security-sandbox/REPORT.md` §13 |
| 04 | WP-R09D | Script execution | VERIFICATION PENDING | Stop added to a pending approval (A7); the cancellation scenario now presses it. Registered tool **26/26** (308 s, no temporary patch), desktop **13/13**, real-process crash recovery **2/2**, `bun run check` 34/34. Pending: macOS, packaged, 0/330 stress, four UI surfaces — `doc/fix/script-execution/R09D-REPORT.md` |
| 05 | WP-R09E | Agent and SDK lifecycle | NOT STARTED | Blocked |
| 06 | WP-R09F | Built-in browser | NOT STARTED | Blocked |
| 07 | WP-R07 | Conversation and task management | NOT STARTED | Blocked |
| 08 | WP-R08 | Core extension framework | NOT STARTED | Blocked |
| 09 | WP-R10 | Built-in intelligence and skills | NOT STARTED | Blocked |
| 10 | WP-R11 | Final regression testing | NOT STARTED | Blocked |
| 11 | WP-13 | Production packaging and release | NOT STARTED | Blocked |

Marketplace items, individual plugins and third-party extension packages are out of scope for every row
above and are not tracked here.

## WP-R09A — requirement detail

| Req | Requirement | Priority | Status | Implementation | Files | Test command | Result | Evidence | Commit | Blockers | Next action |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A.1 | Identify latest main, branches, worktrees, PRs | P0 | VERIFIED | `origin/main` = `ea76bd23`; 91 remote branches, 65 worktrees, 1 stash inventoried | — | `git branch -r --format`, `git worktree list` | pass | REPORT §2, §16 | — | — | none |
| A.2 | Identify active branches and worktrees | P0 | VERIFIED | Pre-existing worktrees left untouched; new work isolated in `.worktrees/OB-wp-r09a` | — | `git worktree list` | pass | REPORT §2 | — | — | none |
| A.3 | Recover repository verification fixes | P0 | IMPLEMENTED | Cherry-picked `38149ef6`, `845a90ff` (doctor + twelve-stage pipeline + concurrency lever) | `packages/script/src/environment-doctor.ts`, `script/verify-local.ts`, `script/typecheck.ts`, `package.json` | `bun run doctor`; `bun run verify:local`; `bun packages/script: bun test test/environment-doctor.test.ts` | doctor FAIL (host tools), verify FAIL (5 stages), tests 13/13 pass | REPORT §8 | `14fcd572`, `28f13fec` | `pwsh`, `rg` absent | Re-run after host tools installed |
| A.4 | Recover sandbox drive lifecycle fixes | P0 | IMPLEMENTED | Cherry-picked `18f059db` (early-exit release, ledger release, ownership sweep, project-scoped change scan) | `packages/core/src/process/lifecycle.ts`, `shell.ts`, `shell/drive.ts`, `shell/sandbox.ts`, `change-set.ts`, `git.ts` | `bun packages/core: bun test test/process-lifecycle.test.ts test/sandbox-drive-lifecycle.test.ts` | 19/19 pass (real Windows processes) | REPORT §8 | `d74eed0b` | — | Include in WP-R09C evidence |
| A.5 | Investigate named branches and commits | P0 | VERIFIED | Both branches deleted upstream, neither merged; commits reachable only locally | — | `git merge-base --is-ancestor`, `git cherry`, `git branch -r --contains` | pass | REPORT §5 | — | — | none |
| A.6 | Verify whether changes are already in main | P0 | VERIFIED | Neither commit is an ancestor of `main`; no equivalent content present | — | `git log origin/main..<sha>` | pass | REPORT §4 A1/A2 | — | — | none |
| A.7 | Identify duplicated/conflicting/outdated/abandoned work | P1 | AUDITED | Seven remote branches hold unapplied commits; `feature/OB-project-lifecycle-gate` has none unapplied | — | `git cherry origin/main <branch>` | pass | REPORT §16 | — | — | Triage per owning WP |
| A.8 | Resolve integration conflicts safely | P0 | VERIFIED | Cherry-picks applied with zero conflicts; `main` had not touched the affected source paths since the branch bases | — | `git cherry-pick -x` | pass | REPORT §6 | — | — | none |
| A.9 | Fix dependency and build configuration | P0 | VERIFIED | CLI build install now resolves from the pinned lockfile (`--frozen-lockfile --force`), installing every platform's optional binaries without touching `bun.lock`; unused `pkg` import removed | `packages/cli/script/build.ts` | `bun run script/build.ts --single` | exit 0; artifact runs (`openbots v0.0.0-…`) | REPORT §8 | — | — | Full multi-target build in WP-13 |
| A.10 | Resolve Bun install/package-resolution/environment issues | P0 | VERIFIED | `bun install --frozen-lockfile` exit 0 (2163 packages); lockfile stable after build install | — | `bun install --frozen-lockfile` | pass | REPORT §8 | — | — | none |
| A.11 | Investigate TS memory exhaustion and lint allocator failures | P1 | VERIFIED | Neither reproduces: `bun run check` and `typecheck:tsc` both pass 34/34; oxlint passes | — | `bun run check`, `bun run typecheck:tsc` | pass | REPORT §8 | — | — | none |
| A.12 | Stabilize doctor and local verification commands | P0 | IMPLEMENTED | Doctor reports detected/expected/status/reason/remediation; `verify:local` classifies each stage and exits 2 on blocked | `packages/script/src/environment-doctor.ts`, `script/verify-local.ts` | `bun run doctor`, `bun run verify:local` | doctor FAIL (host), verify FAIL exit 1 | `.audit/verify-local.{json,md}`, `.audit/environment.{json,md}` | `14fcd572` | `pwsh`, `rg` | Install tools, re-run |
| A.13 | Verify Git hooks and CI configuration | P1 | VERIFIED | `.husky/pre-push` runs `bun run check` (passes); `check.yml` = lint + `typecheck:tsc` + lint-changed; `test.yml` unchanged | `.husky/pre-push`, `.github/workflows/{check,test}.yml` | `bun run check` | pass | REPORT §10 | — | `verify:local` cites a `test.yml / search` job that no longer exists (B6) | Correct the citation |
| A.14 | Produce a verified repository baseline | P0 | IMPLEMENTED (verification incomplete) | Green: install, lint, namespace, both typecheckers, recovered suites, search, integration, real CLI build, evidence scan. Red: PowerShell-dependent cases, B3, B4, B7 | — | `bun run verify:local` | FAIL exit 1 (2 of the original 5 stages now pass) | REPORT §8, §13 | — | `pwsh`, B3, B4, B7 | Resolve blockers before WP-R09B |

## Unresolved defects carried forward

| ID | Description | Priority | Owner WP | Reference |
| --- | --- | --- | --- | --- |
| B1 | `pwsh` absent — only `windows-installer.test.ts` and the doctor's CI-parity check fail; every shell case now passes on in-box PowerShell 5.1 | P1 | environment | REPORT §7 R3 |
| B2 | `rg` absent from PATH — search suites pass from the product's managed cache; the doctor still reports the CI-parity requirement | P2 | environment | REPORT §7 R4 |
| B3 | ~~Three `tool-shell` cases fail on unmodified `origin/main`~~ — **resolved**: 77 pass / 0 fail once the sandbox launcher is built | — | WP-R09C | REPORT §6 |
| B4 | ~~Security suite `mcp` target: 1 failure~~ — **resolved**: 503 cases, 0 fail | — | WP-R09C | REPORT §8 |
| B5 | Six branches with unapplied commits; `d61d4634` is already in `main` by content, `71932009` recovered by this package | P2 | per WP | REPORT §3 |
| B6 | ~~`verify:local` cites a workflow job that no longer exists~~ — **fixed**: cites `test.yml / search-platforms` | — | WP-R09A | REPORT §5.8 |
| B7 | ~~`TaskPlan` settled status can still move to `ready`; documented transition missing~~ — **fixed**: the model and the test now both encode the retry exception | — | WP-R09A | REPORT §4.2 |

## WP-R09A re-verification at `03ace4c6`

Full detail, commands and measured evidence: `REPORT.md`. Only the requirement rows whose result
changed are listed here; every other WP-R09A row above still describes the earlier `ea76bd23` run.

| Req | Requirement | Priority | Status | Root cause | Implemented change | Evidence | Remaining blocker |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A.10 | Dependency installation and package resolution | P0 | **VERIFIED** | Deep worktree path pushed a vendored dependency past Windows `MAX_PATH`; the linker failed one package and left it empty | Added the `install-path-length` doctor check; worktree relocated to a shorter path | `bun install --frozen-lockfile` exit 0 with all 1139 files; 247 chars failed, 227 succeeded | none for a normal-length path |
| A.11 | TypeScript memory exhaustion and lint allocator failures | P1 | **VERIFIED** | Do not reproduce on this host | none | `bun run check` 34/34 | none |
| A.12 | Doctor and local verification commands | P0 | **IMPLEMENTED** | — | Corrected the `test.yml / search-platforms` citation; added the install path-length check | `bun run doctor` 15 pass / 2 warn / 2 fail; `verify:local` 9 passed / 2 failed | `pwsh`, `rg` |
| A.13 | Git hooks and CI configuration | P1 | **VERIFIED** | The `case()` expression defect is fixed on `main`; no workflow uses it | none | `grep -rn "case(" .github/workflows/` is empty; both files build `concurrency.group` from `format` | account-level Actions minutes still unverified from here |
| A.14 | Verified repository baseline | P0 | **IMPLEMENTED** | — | §5 of `REPORT.md` | install, lint, both typecheckers, schema 195/195, shell 77/0, security 503/0, integration PASS | two recorded AI fixtures; `pwsh`/`rg` |
| A.15 | Recover valid existing fixes | P0 | **IMPLEMENTED** | `d61d4634` was already in `main`; `71932009` was never merged | Recovered the Homebrew `node@22` candidates | `bash -n start-openbots-macos.command`; macOS behaviour **BLOCKED** (no host) | macOS verification |
| A.16 | Stale shared-test contracts | P0 | **VERIFIED** | The rebranding and new durable events left expectations behind; `97ee1e35` half-rebranded two recordings | `task-plan-status`, `event-manifest`, `transcription-recording`, client `session.list` mock, OpenAI recording restored | schema 195/195, client 9/9, ai provider 1310 pass | one recorded fixture (ElevenLabs) needs re-recording |

## WP-R09B — desktop runtime stabilization (detail)

Branch `fix/OB-desktop-runtime`, base `origin/main@43909072`. Report: `doc/fix/desktop-runtime/REPORT.md`,
tracker: `doc/fix/desktop-runtime/DEFECT-TRACKER.md`.

| Item | State | Evidence |
| --- | --- | --- |
| B1 local CLI staging (`cli-windows-x64` vs `-baseline`) | Fixed | `resolveBuiltCliPackage`, 7 contract cases, packaged build exit 0 |
| B2 benchmark waited for a fixed `service.json` | Fixed | `bench-startup.ts` reads the channel-named registration; run reached `service warm` |
| Shutdown bounds (DR-01) | Verified (dev build) | 10 s internal bound never reached; quit work ≤ 1.3 s; 0 hangs in 14 launches |
| Crash recovery (DR-08) | Partial | 13/14 iterations; first run after a fresh build returned `EPERM` removing the profile for the full 15 s window, no process survived |
| Process cleanliness (DR-11) | Partial | No `openbots-cli`/`electron` process and no profile left after every run; growth not instrumented |
| Packaged application (DR-07) | Packaging verified, lifecycle blocked | `dist/win-unpacked` built; window never driven (`pwsh` absent for the bench's raiser) |
| Performance (DR-09) | Not measured | Blocked at the same `pwsh` dependency |
| Installer / upgrade / data preservation (DR-10) | Blocked | `pwsh` absent; no N+1 artifact |
| macOS (DR-12) | Blocked | No host |
| Stress (§13) | 14 of 160 iterations | 14 lifecycle scenario executions |
| Identity migration (§10) | Reported, not performed | `doc/fix/packaged-startup/RELEASE-BLOCKERS.md` §2 |
