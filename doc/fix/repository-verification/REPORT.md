# WP-R01 — Repository verification environment and integration stabilization

**Final status: BLOCKED.** The verification environment is diagnosable and the pipeline now covers all
twelve stages, but mandatory gates cannot complete on this host and one P0 product defect (`tool-shell`
hangs under the sandbox launcher) remains open. Environment stabilization is not a release decision.

## 1. Executive summary

- Added a read-only environment doctor that reports requirement, detected value, expected value, status,
  failure reason and remediation for 18 checks derived from repository configuration.
- Extended the existing `verify:local` mirror (no second framework) into the twelve required stages, with
  PASSED/FAILED/BLOCKED/SKIPPED/NOT RUN classification, per-command timeouts, out-of-memory diagnostics,
  configurable turbo concurrency and both Markdown and JSON reports.
- Found and fixed a real gap in the local mirror: CI builds the Windows confinement launcher before the
  security gate, but `verify:local` did not. Without it, 40 sandbox cases failed and looked like product
  defects. With it, those cases pass; `tool-shell` then hangs, which is a distinct P0.
- Reproduced ENV-02, ENV-03, ENV-05, ENV-06, ENV-10, ENV-11 and ENV-12 with exact output. ENV-01, ENV-04 and
  ENV-07 were not reproducible after installing dependencies on this host. ENV-08 is a workflow-target
  defect; ENV-09 and ENV-13 remain unverified.
- All seven audited fix branches are already ancestors of `origin/main` with empty diffs; none required a
  merge, and each readiness row documents that its evidence is the `origin/main` run.
- 137/137 `@openbots/script` tests pass, 26/28 typecheck tasks pass, and five of six security suites pass.
  Lint, typecheck, the full unit sweep, builds, e2e and packaged verification did not complete.

## 2. Repository, branch, worktree, HEAD

| Field | Value |
| --- | --- |
| Repository | `https://github.com/b20vineeth/openBots` |
| Default branch | `main` |
| Fetched `origin/main` | `397d35dac7b963c1a8ab78a6617302d950de126b` (PR #144) |
| Worktree | `D:/app/proj/openbots-dev/.worktrees/OB-repo-verification` |
| Branch | `fix/OB-repository-verification-stability` (created from `origin/main`) |
| Base commit | `397d35da` |
| Previously checked-out branch in the main worktree | `fix/OB-project-folder-icons` (left untouched; its two untracked directories were not modified) |
| Existing worktrees | 66 (listed by `git worktree list`); none removed or modified |

## 3. Environment issues identified

| ID | Finding | Classification |
| --- | --- | --- |
| ENV-02 | `rg` absent from `PATH` and from the packaged resource directory | Environment configuration |
| ENV-03 | `pwsh` absent; in-box PowerShell 5.1 present | Environment configuration |
| ENV-05 | oxlint panics: `Insufficient memory to create fixed-size allocator pool` | Resource limitation |
| ENV-06 | `@openbots/core` typecheck: `VirtualAlloc … errno=1455`, `fatal error: out of memory` | Resource limitation |
| ENV-10 | Bun copyfile link failure for `@sentry/server-utils@10.73.0` | Dependency configuration / upstream linker |
| ENV-11 | No compiled CLI artifact; packaged stage BLOCKED | Build output absent |
| ENV-12 | No `gh`; PR/Actions inspection unavailable | External blocker |
| ENV-01 | Not reproduced: Node `v24.14.1` satisfies `>=22.12.0` | Environment configuration (resolved) |
| ENV-04 | Not reproduced: Electron `44.9.1` resolves after install | Dependency configuration (resolved) |
| ENV-07 | Not reproduced: ports 3000 and 6006 free | Environment configuration (resolved) |
| ENV-08 | Storybook workflow targets the retired `dev` branch | Test-infrastructure defect |
| ENV-09 | CLI build not executed; cannot classify | Unverified |
| ENV-13 | Actions visibility unavailable without `gh`; cannot classify | External blocker |

## 4. Root causes

| Area | Root cause |
| --- | --- |
| Missing executables | They are separate installations that CI provisions explicitly (`choco install ripgrep`, runner images with PowerShell 7); a developer host is not provisioned the same way |
| Memory failures | The host has ~1.5 GiB free of 15.7 GiB. oxlint allocates a fixed pool per worker; the TypeScript native compiler hit the Windows commit limit. Neither is a code defect |
| Sandbox failures | The security gate depends on `packages/core/native/windows-sandbox/bin/openbots-sandbox.exe`, a build artifact. CI builds it first; the local mirror did not |
| `tool-shell` hang | With the launcher present, a single shell case never returns. The launcher is unsigned; the runner kills the child at the test timeout. Underlying cause requires a dedicated sandbox investigation |
| `session-create` failure | The test sends `/unused`, which `Location.PublicRef`'s `AbsolutePath` schema correctly rejects on Windows. A test fixture defect, not a server defect |
| Link failure | Bun's copyfile linker fails on one transitive package; the rest of the install completes and no source imports the missing path |

## 5. Changes implemented

| File | Change |
| --- | --- |
| `packages/script/src/environment-doctor.ts` | New read-only doctor: 18 checks, configurable thresholds, process/temp/sandbox-drive attribution, Markdown report, resource snapshots |
| `packages/script/test/environment-doctor.test.ts` | 13 new tests covering version rules, verdict precedence, required fields, port warnings, process attribution, snapshots, `subst` parsing and Markdown |
| `packages/script/package.json` | Export the doctor module |
| `script/environment-doctor.ts` | New CLI entry point (`--json`, `--markdown`, `--only`, `--list`) |
| `script/verify-local.ts` | Twelve stages, NOT RUN recording, per-command timeout, OOM classification, configurable concurrency, launcher prerequisite, resource cleanup verification, Markdown + JSON reports |
| `script/typecheck.ts` | `bun run typecheck` wrapper that honors `OPENBOTS_TURBO_CONCURRENCY` (default 3, as CI) |
| `package.json` | `bun run doctor` script |
| `doc/fix/repository-verification/*` | This report, defect tracker, environment requirements, baseline failures, verification matrix, branch readiness, release blockers, test evidence and committed logs |

No application source, protocol, schema, test expectation, lockfile, linker or Git hook was changed.

## 6. Before and after

| Item | Before | After |
| --- | --- | --- |
| Missing prerequisites | Reported as prose in earlier reports | Doctor names `pwsh` and `rg` with exact remediation; exit 1 |
| Electron | `Cannot find module 'electron/package.json'` in the earlier checkout | `44.9.1` resolved; doctor PASS |
| Sandbox security cases | 40 failures, all `sandbox`/`tool-shell` | `file-access-escape` 17/17, `file-access-path` 20/20, `shell-authorization` 8/8 after the launcher prerequisite was added to the pipeline; `tool-shell` now hangs instead of producing false failures |
| Verification report | JSON only, 8 groups, four statuses | JSON + Markdown, twelve stages, five statuses including NOT RUN |
| Out-of-memory failures | Generic nonzero exit | BLOCKED with the memory evidence, the `--concurrency`/heap remediation, and the measured finding that oxlint's `--threads` does not help |
| Timeouts | None | Configurable per-command timeout; a timeout is BLOCKED, never PASSED |
| Cleanup | Not verified | Snapshot comparison; no OpenBots resource outlived the run |
| Process attribution (during development) | 31 unrelated `bun`/`esbuild` children reported as OpenBots-owned | 0; ownership now requires an OpenBots executable |

## 7. Tests passed, failed, skipped, blocked and not run

| Result | Count / suites |
| --- | --- |
| PASSED | `@openbots/script` 137/137; integration task + event feed 13/13; ripgrep resolver 36 pass; security credentials/isolation/MCP/permissions/secrets-IPC (all pass); sandbox rerun 43 pass |
| FAILED | security full gate 40 (sandbox, before the launcher prerequisite); `windows-installer` 1 (`pwsh`); `session-create` 1 (POSIX fixture); focused `tool-shell` case 1 (timeout) |
| SKIPPED | ripgrep resolver 4; security 90 (documented budgets/platform); sandbox rerun 2 |
| BLOCKED | lint (oxlint OOM); typecheck (`@openbots/core` OOM); security (no `tool-shell` verdict); packaged application (no artifacts) |
| NOT RUN | full unit sweep; CLI build; desktop build; Electron e2e; full baseline sweep; macOS; Linux |

## 8. Remaining P0 defects

1. **Agent shell execution hangs with the sandbox launcher present.** One simple case produces no result in
   90 s; the suite produces no verdict in 300 s. Assigned to a separate sandbox work package. Evidence:
   `evidence/tool-shell-focused.log`, `evidence/security-sandbox-rerun-report.md`.
2. **The repository cannot be linted or typechecked on this host** because of free memory. This is an
   environment blocker, not a code defect, but it means the gates are unproven here.

P1: the Windows-incompatible `session-create` fixture; the Storybook workflow's retired `dev` trigger.

## 9. Branch readiness matrix

All seven branches are already merged into `origin/main` with empty diffs. Full detail, including remote
status and per-branch evidence, is in `BRANCH-READINESS.md`. No branch was merged, rebased or deleted.

| Branch | HEAD | State |
| --- | --- | --- |
| `fix/OB-sandbox-drive-lifecycle` | `81e6eff9` | merged; remote branch deleted; P0 sandbox evidence outstanding |
| `fix/OB-script-approval-lifecycle` | `da9eba99` | merged |
| `fix/OB-packaged-startup` | `6bdf2ea1` | merged; packaged proof outstanding |
| `fix/OB-browser-auth` | `4b05bfba` | merged |
| `fix/OB-task-sdk-lifecycle` | `f98c8989` | merged |
| `fix/OB-queue-pause-resume` | `645147e8` | merged; remote branch deleted |
| `docs/OB-gate-a-extension-audit` | `645147e8` | merged; remote branch deleted |

## 10. Commit and pull request

| Field | Value |
| --- | --- |
| Feature commit | `38149ef6e7adc530895e7c15bc5dc9ae51321546` (followed on the same branch by the documentation/tooling follow-up commit) |
| Push status | **BLOCKED**: the mandatory Husky `pre-push` hook runs `bun run check`, and oxlint panics before linting (ENV-05). `--no-verify` was not used |
| Branch comparison | `https://github.com/b20vineeth/openBots/compare/main...fix/OB-repository-verification-stability` |
| Pull request | not created; `gh` is unavailable (ENV-12) and the branch could not be pushed. The comparison URL is provided instead |

## 11. Recommended next work package

**WP-R02 — Windows sandbox command execution (§10.A/§10.B).** Reproduce the `tool-shell` hang with the signed
and unsigned launcher, capture the launcher/driver diagnostic, and restore a verdict-producing suite. After
that, run the full matrix on a host that passes the doctor's memory check, which unblocks lint, typecheck,
the unit sweep, builds, e2e and packaged verification.

## 12. Final verification status

**BLOCKED.** Verification infrastructure is in place and self-tested; mandatory gates cannot complete on this
host, and the sandbox P0 remains open. No security check was disabled, no test was weakened, no lockfile or
hook was modified, and no related branch was merged.
