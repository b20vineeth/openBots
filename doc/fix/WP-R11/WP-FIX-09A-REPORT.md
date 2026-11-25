# WP-FIX-09A — CLI startup, dependency repair, CI stabilization and PR stack integrity

Status: **PARTIAL**. The reproducible source defects are fixed and verified. Three verification
stages still fail for reasons outside the source tree: two missing host prerequisites and one
pre-existing workspace install gap. Nothing in this work package is blocked by an unverified
correctness claim — the failures are reported, not suppressed.

- Branch: `fix/OB-fix-09a-cli-startup`
- Base: `origin/main` @ `91c817f2`
- Platform: Windows 11, Bun 1.4.4, Node v24.14.1

## 1. Repository baseline

The task description reported `origin/main` at `75f02cc7` and a four-deep PR stack starting at
#183. Both were stale:

| Reported | Actual |
| --- | --- |
| `origin/main` = `75f02cc7` | `origin/main` = `91c817f2` — *Merge pull request #183* |
| #183 open at `a2024cca` | #183 **already merged** into `main` |
| #184 head `f26c2f0f` | `origin/fix/OB-scheduler-background-execution` = `2d90d1e1` |
| #185 head `30b4b6ca` | `origin/fix/OB-unified-tool-discovery` = `a0724705` |
| #186 head `550a19e3` | unchanged at `550a19e3` |

The branch names previously reported for #184 and #185 were also swapped relative to the merge
commits they now contain: `fix/OB-scheduler-background-execution` ends in a merge of #185, and
`fix/OB-unified-tool-discovery` ends in a merge of #186.

## 2. Confirmed defect results

| ID | Result | Evidence |
| --- | --- | --- |
| D-R11-16 | **RESOLVED** | §3, `packages/cli/test/startup.test.ts` |
| FIX-09A-01 | **BLOCKED** — host prerequisites | §8 |
| FIX-09A-02 | **NOT REPRODUCED** — lint is clean | §7 |
| FIX-09A-03 | **RESOLVED** | §4, 195/195 schema tests |
| FIX-09A-04 | **NOT REPRODUCED** — 0 failures | §6 |
| FIX-09A-05 | **VERIFIED** — corrections are ancestors of `main` | §9 |
| FIX-09A-06 | **BLOCKED** — no PR/API access on this host | §11 |
| FIX-09A-07 | **VERIFIED** | §5 |
| FIX-09A-08 | **RESOLVED (hardened)** | §5.2 |
| FIX-09A-09 | **PARTIAL** — 7/12 passed, 3 failed, 5 not run | §8 |
| FIX-09A-10 | **PARTIAL** — stack state measured, rebase required | §10 |

## 3. D-R11-16 — CLI startup failure

### Reproduction (baseline `91c817f2`)

```text
$ bun packages/cli/src/index.ts --version
error: Cannot find module 'react/jsx-dev-runtime' from
  'D:\app\proj\openbots-dev\packages\tui\src\config\index.tsx'
Bun v1.4.4 (Windows x64)
exit code 1
```

Two corrections to the reported record: the failing module is `react/jsx-dev-runtime` (the dev
transform), and the failing file is `packages/tui/src/config/index.tsx` — not
`packages/tui/src/config/v1/index.tsx`.

### Root cause

Bun transpiles JSX with the tsconfig of the directory it is **invoked in**, not the tsconfig beside
the entry file. The root `tsconfig.json` declared no JSX options, so Bun fell back to its default
React runtime:

```text
cd packages/cli && bun src/index.ts --version   -> openbots vlocal   (tsconfig has jsxImportSource)
cd <repo root> && bun packages/cli/src/index.ts -> react/jsx-dev-runtime  (root tsconfig has none)
```

This ruled out the other candidate causes the task listed: `react` is **not installed anywhere** in
the workspace (only `@types/react`, used by Storybook), so this was never a legitimate transitive
React requirement. It was also not a package-exports or lockfile problem — `bun.lock` is byte
identical between the old and new `main`.

### Correction

The root `tsconfig.json` now declares the repository's only JSX runtime, matching
`packages/tui/tsconfig.json` and `packages/cli/tsconfig.json`:

```json
"jsx": "preserve",
"jsxImportSource": "@opentui/solid",
```

This is safely scoped: no package tsconfig extends the root one (the two `../tsconfig` references
resolve to package-local files that already declare their own runtime), and the root config only
governs Bun runs launched from the repository root and root-level `script/*.ts` files.

### Verification

| Check | Result |
| --- | --- |
| `bun packages/cli/src/index.ts --version` (root cwd) | exit 0, `openbots vlocal` |
| `bun packages/cli/src/index.ts --help` | exit 0, full command surface |
| `cd packages/cli && bun src/index.ts --version` | exit 0 (previously working path intact) |
| TUI module tree import from root cwd | `index.tsx`, `config/index.tsx`, `app.tsx` all load |
| `packages/cli` new `startup.test.ts` | 2 pass, 0 fail |

Regression coverage is `packages/cli/test/startup.test.ts`, which spawns the real entrypoint from
both the repository root and the package directory and asserts a clean exit plus the version banner.

## 4. FIX-09A-03 — schema test failures

Three failures, all from **stale hand-maintained fixtures**, corrected against the shipped
contracts rather than the reverse:

1. `public event manifest > derives durable definitions from explicit definition durability` —
   `EventManifest.Durable` is derived at runtime from `Event.durable(...)` definitions, and later
   work added seven durable events (`session.project.changed.1`, `session.model.fallback.1`,
   `session.inbox.reordered.1`, `session.task.plan.created.1`, `session.task.changed.1`,
   `session.task.control.1`, `session.task.plan.revised.1`). Each is declared with `Event.durable`
   in `packages/schema/src/session-event.ts`; only the expected list was updated.
2. `TaskPlan unified status model > permits exactly the documented transitions`
3. `TaskPlan unified status model > settled work never moves again`

Failures 2 and 3 had one cause: commit `cd1df81c` added the documented retry reopen (a failed or
interrupted task may return to `ready`, and `Control.retry` applies only to those two statuses),
but the test matrix — written in `0e2bde9d`, before that commit — still listed `failed` and
`interrupted` as having no outgoing transition. `canTransition` itself was correct and still
returns a boolean; the array in the failure output was the transition list, not a signature change.

The matrix now records the reopen, and the "settled work" test asserts the exact permitted set
instead of blanket immobility, which is a stronger statement than before. The inaccurate
`/** Statuses a task never leaves. */` comment on `Terminal` was corrected for the same reason.

Result: **195 pass, 0 fail, 993 expect() calls**, and `packages/schema` typechecks clean.

## 5. Windows executable resolution and background service

### 5.1 FIX-09A-07 — background service

Verified on this host with the real CLI:

| Check | Result |
| --- | --- |
| `service start` | `http://127.0.0.1:28895`, exit 0 |
| `service status` | reports the same URL; later `stopped` |
| Duplicate prevention | second `start` returns the existing URL, no second service |
| Authenticated health (`api schedule.health`) | `pid`, `startedAt`, `heartbeatAt`, `tickCount: 8`, `pending/active/schedules: 0` |
| `service stop` | exit 0, status `stopped` |
| Port release | `127.0.0.1:28895` no longer answers (`http=000`) |

The service starts and runs its scheduler **without Electron**. `/health` is not a route in this
server (`/api/health` is the authenticated surface and returns 401 without a ticket); an unknown
path returns 500 rather than 404, which is noted but out of scope here.

### 5.2 FIX-09A-08 — `bun.ps1` / PSSecurityException

Reproduced exactly:

```text
$ powershell -NoProfile -Command "bun --version"
bun.ps1 cannot be loaded because running scripts is disabled on this system.
    + CategoryInfo : SecurityError: (:) [], PSSecurityException
```

Execution policy is `Undefined` at every scope, and this host carries `bun`, `bun.cmd`, `bun.exe`
and `bun.ps1` in the same npm shim directory, so PowerShell's own discovery selects the `.ps1`.

OpenBots' resolution is already native-preferring — `which("bun")` returns `bun.EXE` and
`resolveExecutable` appends `PATHEXT`, which does not list `.PS1`. Two gaps remained and are now
closed in `packages/core/src/cli.ts`:

- `resolveExecutable` filters script-shim extensions (`.ps1`, `.psm1`, `.vbs`, `.vbe`, `.js`,
  `.jse`, `.wsf`, `.wsh`) out of `PATHEXT`, so a host whose `PATHEXT` lists `.PS1` first still
  resolves the real program.
- `resolveCommand` refuses a configured absolute path that names a script shim, with a reason that
  names the cause instead of leaking a `PSSecurityException` from the shell.

No execution policy, Smart App Control or sandbox setting was changed. Covered by two new cases in
`packages/core/test/cli.test.ts`: 29 pass, 1 pre-existing POSIX skip.

## 6. FIX-09A-04 — MCP security suite

Not reproducible on this baseline, at either granularity:

| Run | Result |
| --- | --- |
| `bun test test/mcp-security.test.ts` (independent) | 14 pass, 0 fail |
| `test:security --only mcp` | 86 cases, 85 pass, 0 fail, 1 skip |
| `test:security` (complete, 26 targets) | **PASS** — 503 cases, 437 pass, 0 fail, 66 skip, 221.5 s |

The `--only mcp` run exits PARTIAL (3) by design: `security-suite.ts` downgrades any subset, so a
subset can never be read as a full pass. The complete run is a genuine PASS.

## 7. Lint and typecheck

- `bunx oxlint`: **0 errors** (exit 0). The warning count is inflated because oxlint walks the
  nested `.w/` and `.worktrees/` audit worktrees inside the repo — 91,221 files scanned.
- `bun run lint:changed`: clean.
- verify:local stage 3 (lint, ast-grep GUI rules, SDK docs): **PASSED** in 98 s.
- `packages/schema` typecheck: clean (173 files).
- `packages/core` typecheck: clean (2,167 files, 2 projects).

## 8. Complete local verification (`bun run verify:local`)

Duration 349 s. **7 passed, 3 failed, 5 not run** (the five build/desktop/e2e/packaged/cleanup
stages require `--all`).

| # | Stage | Status | Cause |
| --- | --- | --- | --- |
| 1 | preflight | FAILED | environment doctor: `pwsh` and `rg` absent |
| 2 | dependencies | PASSED | |
| 3 | lint | PASSED | |
| 4 | typecheck | FAILED | `@openbots/stats-server` — pre-existing |
| 5 | unit tests | FAILED | `@openbots/stats-app` — same cause |
| 6 | integration | PASSED | 3/3 |
| 7 | security | PASSED | 2/2 |
| 8–12 | build / desktop / e2e / packaged / cleanup | NOT RUN | needs `--all` |

**Stage 1** is a real host gap, not a bad check. `pwsh` (PowerShell 7) and `rg` (ripgrep) are
genuinely not installed — `where pwsh` and `where rg` both fail, and only Windows PowerShell 5.1
is present. The checks were left intact. Remediation:
`winget install Microsoft.PowerShell` and `winget install BurntSushi.ripgrep.MSVC`, then reopen the
shell.

**Stages 4 and 5** share one pre-existing cause: the two `packages/stats/*` workspace packages were
never linked in this worktree. `packages/stats/server/node_modules` contains no `@openbots`
directory at all, so `@openbots/stats-core/*` cannot resolve:

```text
src/stat-sync.ts(2,31): error TS2307: Cannot find module '@openbots/stats-core/domain/model'
```

This is an install gap, independent of every file changed here. Remediation is a root `bun install`
to link the stats workspace packages, which this work package deliberately did not run because the
storage rules forbid a full dependency reinstall.

## 9. FIX-09A-05 — previously corrected commits

Both reported restoration commits are ancestors of `origin/main`:

| Commit | Subject | In `main` |
| --- | --- | --- |
| `a0309950` | fix(core): restore the tool cancellation contract and current capability context | yes |
| `97d00a9b` | docs(r11): record WP-FIX-01 and WP-FIX-02 results | yes |

Nothing was cherry-picked; ancestry was used so no duplicate patch was introduced.

## 10. FIX-09A-10 — PR stack

The dependency chain `main → #183 → #184 → #185 → #186` is still the shape of the stack, but the
bases are stale: `fix/OB-scheduler-background-execution` (`2d90d1e1`, 4 ahead),
`fix/OB-unified-tool-discovery` (`a0724705`, 5 ahead) and
`fix/OB-code-intelligence-knowledge-documents` (`550a19e3`, 4 ahead) **do not contain
`91c817f2`**, the merge of #183. Each must merge or rebase onto current `main` before it can be
reviewed against it.

Because the shared foundational defects are in `tsconfig.json`, `packages/schema` and
`packages/core/src/cli.ts`, they belong on this branch — which bases directly on current `main` —
and reach the downstream branches when each of those rebases onto `main` after this lands. Putting
them only in the documentation branch (#186) would leave #184 and #185 without the startup fix.

## 11. Blockers

| Blocker | Detail |
| --- | --- |
| GitHub Actions billing | **Unverifiable from this host.** The repository is private, `gh` is not installed, and unauthenticated `api.github.com` returns 404, so no workflow, billing or required-check state could be read. `git fetch` works via stored credentials. |
| PR creation/update | Same limitation: no API or `gh` access, so this branch is pushed to `origin` for a PR to be opened from the web UI. |
| macOS | **BLOCKED** — no macOS host. Not inferred from Windows results. |
| Electron production suites | **NOT RUN** — stages 8–12 require `verify:local --all`, which was not executed; no desktop regression claim is made. |

## 12. Evidence

- `.audit/wp-fix-09a/verify-local.json`, `.md`, `.log` — pipeline result
- `.audit/wp-fix-09a/security-full.log` — complete 503-case security run
- `doc/fix/security/91c817f281fd/` — security suite report for this base
- `.audit/environment.json`, `.audit/environment.md` — doctor output
