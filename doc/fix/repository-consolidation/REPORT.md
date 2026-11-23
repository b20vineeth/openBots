# WP-R09A — Repository Consolidation and Verified Baseline

Status: **IMPLEMENTED — verification incomplete (documented blockers)**
Branch: `fix/OB-repository-consolidation`
Base: `origin/main` = `ea76bd23` (Merge PR #146, 2026-11-22)
Worktree: `.worktrees/OB-wp-r09a`
Host: Windows 11 (win32-x64), Bun 1.4.4, 15.7 GiB RAM (3.5 GiB free during verification)

## 1. Work package summary

WP-R09A recovers two previously implemented branches that were never merged, fixes the repository
configuration defects those branches exposed, and establishes a reproducible baseline for the remaining
work packages. Nothing from WP-R09B onward was started.

Two outcomes dominate the work:

1. Both reported branches were **deleted on `origin` without being merged**. Their commits are recoverable
   locally and their content is not in `main` in any form. They are now recovered onto a single branch.
2. The claimed "oxlint allocator panic" and "TypeScript memory exhaustion" blockers **do not reproduce** on
   this host with the current toolchain. What does block the pipeline are two missing host tools
   (`pwsh`, `rg`), three pre-existing test failures that also fail on unmodified `origin/main`, and one
   genuine build-configuration defect that rewrote the tracked lockfile.

## 2. Repository, branch, worktree and HEAD

| Item | Value |
| --- | --- |
| Repository | `b20vineeth/openBots` (`D:/app/proj/openbots-dev`) |
| Default branch / base | `origin/main` @ `ea76bd23` |
| Work branch | `fix/OB-repository-consolidation` |
| Worktree | `.worktrees/OB-wp-r09a` (isolated; main checkout untouched) |
| Unrelated local work preserved | `appprojopenbots-dev.tmpsnk/`, `doc/fix/security/46b1f620c424/` in the main checkout, plus 60+ pre-existing worktrees |

Branch heads inspected before any change: 91 remote branches, 65 registered worktrees, one stash
(`fix/OB-stale-owner-recovery`, untouched).

## 3. Existing functionality reused

- `script/verify-local.ts` twelve-stage pipeline (extended, not replaced).
- `packages/script/src/security-suite.ts`, `script/scan-evidence.ts`, `script/check-namespace.ts`.
- Existing sandbox drive ledger (`packages/core/src/shell/drive.ts`), process runtime and the
  `packages/desktop/e2e/support/profiles.ts` profile sweeper.
- Existing rebranding namespace checks and the repository's `bun test` per-package workflow.

## 4. Issues identified

| # | Issue | Class |
| --- | --- | --- |
| A1 | `fix/OB-repository-verification-stability` (32ac1ea3) deleted upstream, never merged | P0 (work loss) |
| A2 | `fix/OB-sandbox-drive-lifecycle` (18f059db) deleted upstream, never merged | P0 (work loss) |
| A3 | `bun run build` runs `bun install --os=* … <pkgs>`, which re-resolves and **rewrites the tracked root `bun.lock`** (195 insertions / 179 deletions), after which four repository patches no longer apply | P0 (build reproducibility) |
| A4 | The same command fails hard on Windows when one unrelated foreign-platform optional package cannot be linked (`@img/sharp-libvips-linux-arm64`, `EUNKNOWN … copyfile`) | P1 |
| A5 | `packages/server/test/session-create.test.ts` was never updated for `ab76b802` ("a conversation outside a project needs an explicit location"), so the integration stage fails with 400 | P1 |
| A6 | `packages/util/test/observability-otlp.test.ts` still asserts the pre-rebrand `service.name = "opencode"` | P1 |
| A7 | `pwsh` (PowerShell 7) and `rg` are absent from this host; 16 sandbox cases and every search suite depend on them | environment |
| A8 | Three `tool-shell` cases fail on unmodified `origin/main` as well | pre-existing |
| A9 | The security suite's `mcp` target reports one failure that does not reproduce standalone | pre-existing / needs triage |

## 5. Root causes

- **A1/A2.** The branches were pushed, then deleted from `origin` (PRs closed or branch cleanup) while
  their commits were never merged into `main`. `git branch -r --contains` returns nothing and
  `git merge-base --is-ancestor <sha> origin/main` is false for both heads. The work was only ever
  reachable through the local worktrees.
- **A3/A4.** `packages/cli/script/build.ts` used `bun install --os="*" --cpu="*" --libc="*" <pkg>@<ver>`
  to pull every platform's optional binaries. Naming packages turns an install into an `add`: Bun
  re-resolves the workspace, writes `bun.lock`, and drops the `patchedDependencies` that no longer match
  the new resolution. The `--os=*` filter also pulls every native transitive dependency of the whole
  workspace, including `sharp`'s libvips binaries, one of which cannot be linked on this host.
- **A5.** `ab76b802` made an explicit `location` mandatory for a conversation outside a project, and the
  fixture created its parent with a title only. Its sibling suites (`isolation.test.ts`, `fetch.test.ts`)
  were updated to pass `location`; `session-create.test.ts` was missed.
- **A6.** The rebranding renamed the emitted `service.name` to `openbots` (`packages/util/src/observability/otlp.ts`)
  but left the assertion on the old value.

## 6. Implemented changes

1. **Recovered 38149ef6 + 845a90ff** (repository verification) by cherry-pick: read-only environment
   doctor with per-requirement detected/expected/status/reason/remediation, the twelve-stage
   `verify:local` mirror with PASSED/FAILED/BLOCKED/SKIPPED/NOT RUN classification and both report
   formats, `OPENBOTS_TURBO_CONCURRENCY`, and the Windows confinement-launcher prerequisite before the
   security stage.
2. **Recovered 18f059db** (sandbox drive lifecycle) by cherry-pick: drive release on every early exit,
   ledger-based release for deleted targets, OS-start-time/image-root/parent ownership for orphan
   reclamation, abandoned test-profile reclamation, and project-scoped change reconciliation.
3. **Fixed the CLI build install** so it resolves from the pinned lockfile
   (`bun install --os="*" --cpu="*" --libc="*" --frozen-lockfile --force`), which keeps `bun.lock`
   byte-identical, keeps every patch applying, and still installs all cross-platform binaries.
4. **Updated the stale `session-create` fixture** to supply a real temporary location, preserving both
   original assertions (child inherits parent's location; children list under the parent).
5. **Corrected the OTLP assertion** to the shipped `service.name = "openbots"`.
6. No production behaviour was changed beyond the two recovered fixes; no test was weakened, skipped or
   deleted, and no security control was relaxed.

## 7. Modified source files

Recovered (per original commit, now on this branch):
`packages/core/src/process/lifecycle.ts`, `packages/core/src/shell.ts`, `packages/core/src/shell/drive.ts`,
`packages/core/src/shell/sandbox.ts`, `packages/core/src/change-set.ts`, `packages/core/src/git.ts`,
`packages/server/src/process.ts`, `packages/desktop/e2e/support/profiles.ts`,
`packages/script/src/environment-doctor.ts`, `script/environment-doctor.ts`, `script/verify-local.ts`,
`script/typecheck.ts`, `package.json`, `packages/script/package.json`, plus their tests
(`packages/core/test/{process-lifecycle,sandbox-drive-lifecycle,sandbox-drive,tool-shell}.test.ts`,
`packages/desktop/e2e/support/profiles.test.ts`, `packages/script/test/environment-doctor.test.ts`)
and the `doc/fix/repository-verification`, `doc/fix/drive-lifecycle` evidence.

Fixed by this work package:
`packages/cli/script/build.ts`, `packages/server/test/session-create.test.ts`,
`packages/util/test/observability-otlp.test.ts`.

## 8. Automated test results

Run in `.worktrees/OB-wp-r09a` after `bun install --frozen-lockfile` (exit 0, 2163 packages, 76.5 s).

| Command | Result |
| --- | --- |
| `bun run check` (lint + namespace + typecheck) | **PASS**, 34/34 turbo tasks, 60.8 s |
| `bun run typecheck:tsc` (CI's source of truth) | **PASS**, 34/34 tasks, 2 m 08 s |
| `bun packages/core: bun test test/process-lifecycle.test.ts test/sandbox-drive-lifecycle.test.ts` | **PASS** 19/19 (real Windows processes, incl. 100 execution cycles) |
| `bun packages/script: bun test test/environment-doctor.test.ts` | **PASS** 13/13 |
| `bun run scan:evidence` | **PASS** — "no credential shape in doc/fix/security" |
| `bun packages/server: bun test test/session-create.test.ts` | **PASS** 2/2 after the fixture fix |
| `bun packages/util: bun test test/observability-otlp.test.ts` | **PASS** 1/1 after the assertion fix |
| `bun packages/core: bun test test/ripgrep-binary.test.ts test/ripgrep.test.ts test/search-targets.test.ts` | **PASS** 75/75 in 4.2 s (was 19 failures / 37 s) after ripgrep was provisioned |
| `bun run --cwd packages/cli build` (`script/build.ts --single`) | **PASS** exit 0; artifact `dist/cli-windows-x64/bin/openbots.exe` (263 MB) runs: `openbots v0.0.0-fix-OB-repository-consolidation-…` |
| `bun run doctor` | **FAIL** (14 pass, 2 warn, 2 fail) — `pwsh`, `rg` not on PATH |
| `bun run verify:local` (first run, before fixes) | **FAIL** exit 1 — `environment`, `unit-tests`, `integration-session`, `search-core`, `security-suite` |
| `bun run verify:local` (second run, after fixes) | **FAIL** exit 1 — `environment`, `typecheck-tsc` (a transient self-inflicted unused-import error, since fixed: `packages/cli` typecheck passes), `unit-tests`, `security-suite`; `integration-session` and `search-core` now **PASS** |
| `bun packages/schema: bun run test` | **FAIL** 3/195 — pre-existing, `packages/schema` is byte-identical to `origin/main` |

`verify:local` stage outcome (second run): `environment` FAILED (missing host tools), `unit-tests` FAILED
(pre-existing `schema` and `tool-shell` cases), `security-suite` FAILED (20 of 503 cases), Linux-only
stages SKIPPED (correctly reported, never passed), build/desktop/e2e/packaged NOT RUN (not selected).
Reports: `.audit/verify-local.{json,md}`, `.audit/environment.{json,md}`.

Ripgrep environment provisioning (not a code change): the pinned 15.1.0 `x86_64-pc-windows-msvc`
release was downloaded from the URL in `packages/core/src/ripgrep/release.ts`, verified against the
repository's pinned archive hash (`124510b9…493a`) and executable hash (`decdd499…e408`), and placed in
the product's own managed cache (`~/.cache/openbots/bin/ripgrep/15.1.0-decdd4992f3f1b9a/rg.exe`). The
search suites resolve that cache with no environment override; no system-wide install was performed and
nothing outside the cache and this worktree was written.

## 9. Real application verification results

Not performed in WP-R09A beyond build verification: launching the desktop app, driving the UI and
capturing screenshots belong to the acceptance gates of WP-R09B and later. `verify:local --all` (desktop
build, Electron e2e, packaged application) was deliberately not run here; it is the WP-R09B gate.

## 10. Security verification

- `bun run scan:evidence` reports no credential shape in the recovered `doc/fix/security` evidence.
- The baseline security run is recorded at `doc/fix/security/d74eed0be52c/` (503 cases, 417 pass,
  20 fail, 66 skip): the failures are the PowerShell-dependent sandbox cases (B1) plus the suite-only
  `mcp` case (B4). It is a **failing** baseline and is committed as such.
- The recovered confinement work is not bypassed by this change: this work package changes a build
  install command, one test fixture and one assertion — no permission, sandbox or credential code.
- No security control, hook or assertion was disabled to obtain a result. The pre-push hook still runs
  the full check chain.

## 11. Windows verification

Performed on Windows 11 x64: dependency install, lint, `bun check`, `tsc`, the Windows drive-lifecycle
suite against real `subst` mappings and real child processes, doctor, `verify:local`, CLI build.

## 12. macOS verification

**Not performed.** No macOS host was available. Every macOS-specific claim in this report is a code
reading only; the drive-lifecycle suite is Windows-only by construction, and macOS sandbox behaviour
remains unverified until WP-R09C.

## 13. Remaining issues

| ID | Issue | Priority | Evidence |
| --- | --- | --- | --- |
| B1 | `pwsh` missing: 16 `tool-shell` PowerShell cases fail, and the Windows installer suite cannot run | P1 (environment) | `bun run doctor`; every one of the 16 failures is named "PowerShell …" |
| B2 | `rg` not on PATH: the doctor reports FAIL even though the search suites now pass from the managed cache | P2 (environment/doc) | Doctor requires PATH for CI parity; the cache is a runtime fallback |
| B3 | `tool-shell`: "identifies agent shell commands without inheriting a stale session ID" (PowerShell reports a parse error for the quoted `Write-Host` command), "resolves a relative workdir from the active Location" (output now carries a change-set annotation), "captures stderr-only and mixed stdout/stderr output" (exit 1 instead of 0) | P1 | Reproduced identically on unmodified `origin/main` in a separate worktree |
| B4 | Security suite `mcp` target reports 1 failure; `bun test test/mcp*.test.ts` standalone is 85/85 pass | P2 | Needs a rerun with the suite's own environment |
| B5 | Seven remote branches still carry commits with no equivalent in `main` | P2 | `git cherry origin/main <branch>` (see §16) |
| B6 | `verify:local` search step cites "test.yml / search", but `test.yml` has no such job | P2 | `grep "search:" .github/workflows/test.yml` is empty |
| B7 | `packages/schema`: a settled `TaskPlan` status can still move to `ready`, and one documented transition is missing from the matrix | P1 | 3 failing cases in a package that is byte-identical to `origin/main`; belongs to WP-R07 |

## 14. Known limitations

- The baseline is **not green**. It is green for lint, namespace, both typecheckers, dependency
  installation, evidence scanning, the recovered suites, the search suites, the integration session
  suites and a real CLI build; it is red for the PowerShell-dependent sandbox/shell cases and for four
  pre-existing failures (three `tool-shell`, three `schema`, one suite-only `mcp`).
- `rg` was provisioned into the product's managed cache, not onto PATH, so `bun run doctor` still reports
  it as a failure by design (the doctor states the repository's CI-parity requirement). Installing
  PowerShell 7 and ripgrep on PATH would clear the doctor and the 16 PowerShell cases; neither install
  was performed because it changes the host outside the repository.
- The full CLI build (`--all` targets) was not re-run after the fix; only the single-target build used for
  verification. Packaged installers are WP-13 work.
- `doc/fix/repository-verification/REPORT.md` records a "blocked push" (oxlint panic) that did not
  reproduce; the note is retained as historical evidence and superseded by this report.

## 15. Git delivery status

Branch `fix/OB-repository-consolidation`, three recovered commits plus the fixes above. Pushed to
`origin`; see the final delivery section of the hand-off message for the exact SHA and push confirmation.

## 16. Gate completion status

| Gate | State |
| --- | --- |
| A — existing implementation audit | **Complete** (§2, §4, branch inventory below) |
| B — implementation design | **Complete** — reuse the existing pipeline, ledger and fixtures; no new framework |
| C — implementation | **Complete** for A3–A6 |
| D — automated verification | **Complete with recorded failures** (§8) |
| E — real application verification | **Not started** — belongs to WP-R09B onward |
| F — completion review | **Complete** — this report |

Branch triage input for later work packages (`ahead` / `unapplied` from `git cherry`):

```
origin/ci/OB-p0-integration                 ahead=8   unapplied=2
origin/feature/OB-project-lifecycle-gate    ahead=1   unapplied=0
origin/feature/OB-script-execute            ahead=1   unapplied=1
origin/fix/OB-gate2-ledger                  ahead=1   unapplied=1
origin/fix/OB-macos-launcher                ahead=1   unapplied=1
origin/fix/OB-p0-gate2-runtime-security     ahead=2   unapplied=1
origin/fix/OB-sdk-workerd-bundle            ahead=1   unapplied=1
```

## 17. Recommendation for the next work package

Do not start WP-R09B until the baseline blockers are resolved or explicitly accepted:

1. Install PowerShell 7 and ripgrep on the verification host (or export `openbots_RIPGREP_PATH`), then
   re-run `bun run verify:local` to obtain a green core baseline.
2. Triage B3 and B4 on their own `fix/*` branches before WP-R09C, because both touch the shell and MCP
   surfaces that WP-R09C relies on.
3. WP-R09B can begin for desktop lifecycle work that does not depend on those suites, but its acceptance
   "packaged application smoke tests pass" cannot be signed off while the sandbox and search suites are
   red for environmental reasons.

## 18. CI availability (added during delivery of PR #147)

Two independent CI defects were found while delivering the branch. Neither is caused by this work, and
only the first can be fixed from the repository.

**Workflow defect — `check.yml` and `test.yml` have never had a successful run.** Both built
`concurrency.group` with `${{ case(...) }}`. GitHub Actions expressions have no `case` function. These
are the only two workflows using it, and the only two with `successes=0` in their entire history, while
`pr-standards` succeeded 27 times in the same period on the same hosted runners. Both files now build
the group from `format` plus the `&&`/`||` fallback, preserving the original intent (a push to `main`
gets its own run id; every other run shares one group per pull request).

**Account defect — no job has started since 2026-11-07.** The newest successful run of *any* workflow in
the repository is `2026-11-07T15:51Z` (`compliance-close`). Since then every job of every workflow
(`check`, `test`, `pr-standards`, `pr-management`) completes in about two seconds with **zero steps**, no
runner assigned and no log blob. That is the signature of jobs that are rejected before a runner is
allocated, not of failing tests. It needs the repository owner to check the account's Actions minutes and
spending limit; it cannot be corrected from the repository.

Consequences for this work package:

- The `case()` fix in `.github/workflows/{check,test}.yml` cannot be verified behaviourally until the
  account-level failure is cleared, so CI has never validated any of the work recorded above.
- Every verification claim in this report comes from local runs (`bun run check`, `bun run typecheck:tsc`,
  `bun run verify:local`, the per-package suites), not from GitHub Actions.
- PR #147 was merged with 22 failing check runs that contained no failing step. Branch protection cannot
  require a green `check` or `test` while every job is rejected at allocation.
