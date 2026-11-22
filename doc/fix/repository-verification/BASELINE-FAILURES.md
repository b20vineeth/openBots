# Baseline failures — WP-R01

Two baselines exist and must not be conflated:

| Baseline | Commit | Scope | Status |
| --- | --- | --- | --- |
| Historical WP-03 baseline | `2e70336124b1` | all 32 discovered targets, 15,470 cases | recorded at the time; **stale** relative to current `origin/main` |
| WP-R01 live baseline | `397d35da` (`origin/main`) | the stages and suites listed below | executed 2026-11-22; full 32-target sweep **NOT RUN** |

The full sweep was not repeated because the historical run took 21 min 56 s on a host with more free memory,
and this host panicked the TypeScript compiler at 1.5 GiB free (ENV-06) and oxlint at the same pressure
(ENV-05). Reproducing the sweep requires a host that passes the doctor's memory check. The exact command is:

```bash
bun script/report-baseline.ts --run --timeout 1200
```

## 1. Historical baseline (for reference only)

From `doc/fix/baseline/2e70336124b1/summary.md`:

- 32 targets: 25 pass, 7 fail, 0 skip, 0 not run, 0 execution error.
- 15,470 cases: 14,190 pass, 93 fail (0 known, 93 new), 1,187 skip.
- Owning packages of the 93 failures: `@openbots/core` (D01, D02, D05, D06), `@openbots/cli` (D04, D07, D10),
  `@openbots/desktop` (D03), `@openbots/app` (D08, D09), `@openbots/client` (D11, D12), `@openbots/schema`
  (D13), `@opencode/script` (D14).

This table is evidence of what the repository looked like at `2e70336`. It is **not** evidence about
`397d35da`.

## 2. Failures reproduced in WP-R01

Each row names the exact command, the observed result and the classification. Raw output is in
`.audit/*.log` and summarised in `TEST-EVIDENCE.md`.

| # | Symptom | Command | Result | Classification | Introduced by WP-R01? |
| --- | --- | --- | --- | --- | --- |
| 1 | oxlint allocator panic | `bunx oxlint <4 changed files>` | exit 9, `Insufficient memory to create fixed-size allocator pool` | Resource limitation (ENV-05) | No — host memory |
| 2 | TypeScript compiler panic | `bunx turbo typecheck:tsc --concurrency=1` | `@openbots/core` → `VirtualAlloc … errno=1455`, `fatal error: out of memory`; 26/28 tasks passed | Resource limitation (ENV-06) | No — host memory |
| 3 | Bun link failure | `bun install --frozen-lockfile` | exit 1, `failed to link package: @sentry/server-utils@10.73.0 (copyfile)` | Dependency configuration / upstream linker (ENV-10) | No — reproduced on a fresh worktree at `origin/main` |
| 4 | Windows installer suite fails | `cd packages/desktop && bun test scripts/windows-installer.test.ts` | 0 pass, 1 fail: `spawn pwsh ENOENT` at line 15 | Environment configuration (ENV-03); matches historical OB-003/D03 | No |
| 5 | Session-child integration fails | `cd packages/server && bun test test/session-create.test.ts` | 1 pass, 1 fail: `POST /api/session` → 400 instead of 200 | **Test infrastructure defect**: the payload sends `location.directory = "/unused"`, a POSIX absolute path that `Location.PublicRef`'s `AbsolutePath` rejects on Windows | No — deterministic on `origin/main` |
| 6 | Search suites cannot resolve ripgrep | `cd packages/core && bun test test/ripgrep.test.ts …` | not run in WP-R01; the resolver suite (`ripgrep-binary.test.ts`) passes 36/4 skip, and the doctor reports no `rg` | Environment configuration (ENV-02) | No |

### Reproduction discipline

- Row 5 was re-run alone (same file, same result), so it is not a parallel-execution flake.
- Rows 1–3 are infrastructure results produced before any application source edit; WP-R01 contains no
  change to `packages/core`, `packages/desktop`, `packages/server` or the lockfile.
- Row 5's failure is a test expectation that cannot hold on Windows. It must be corrected in the test with a
  platform-appropriate absolute path, not by relaxing `AbsolutePath` in production.

## 3. Consolidated failure register

| ID | Defect | Evidence | Owner work package | Severity |
| --- | --- | --- | --- | --- |
| WP-R01-B1 | `session-create.test.ts` uses a POSIX absolute path in a cross-platform suite | `.audit/session-create-alone.log` | Test infrastructure (new WP) | P1 |
| WP-R01-B2 | oxlint allocator panic under low memory | `.audit/doctor.out`, command transcript | Environment (host) | Blocker for lint on this host |
| WP-R01-B3 | TypeScript native compiler OOM in `@openbots/core` | `.audit/typecheck.log` | Environment (host) | Blocker for typecheck on this host |
| WP-R01-B4 | Bun `@sentry/server-utils` copyfile link failure | `.audit/install.log` | Upstream Bun / dependency configuration | No observed runtime impact |
| WP-R01-B5 | `pwsh` absent → PowerShell suites fail or skip | `.audit/pwsh-installer.log` | Environment (host) | Blocker for PowerShell evidence |
| WP-R01-B6 | `rg` absent → search suites cannot run | `.audit/ripgrep-binary.log`, doctor | Environment (host) | Blocker for search evidence |

## 4. Not classified as pre-existing without evidence

The historical D01–D14 failures from `2e70336` were **not** re-attributed to `397d35da`. Only the six rows
above were observed on the current commit. Anything else remains "unverified at this commit", not
"pre-existing".
