# Verification matrix — WP-R01

Commit under test: `397d35da` (`origin/main`) plus the WP-R01 verification tooling. Host: Windows
`10.0.26300` x64, ~1.5 GiB free memory.

Status vocabulary is the required one: **PASSED**, **FAILED**, **BLOCKED**, **SKIPPED**, **NOT RUN**. A
blocked or unexecuted stage is never counted as passed.

| # | Stage | Status | What ran | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Environment preflight | **FAILED** | `bun run doctor` — 18 checks, 14 pass, 2 warn, 2 fail (`pwsh`, `rg`) | `evidence/environment.md` |
| 2 | Dependency verification | **PASSED** | `bun install --frozen-lockfile --dry-run` + `bun run verify:vendor` | `evidence/deps.out` |
| 3 | Lint | **BLOCKED** | oxlint panicked before linting: fixed-size allocator pool, insufficient memory (ENV-05); `--threads=1` on one file panicked too | `evidence/oxlint.log`, `evidence/oxlint-single-file-threads1.log` |
| 4 | Type checking | **BLOCKED** | `turbo typecheck:tsc --concurrency=1`: 26/28 tasks passed; `@openbots/core` compiler OOM (`errno=1455`) | `evidence/typecheck.log` |
| 5 | Unit tests | **NOT RUN** (full) | Targeted suites only: `@openbots/script` 137 pass; ripgrep resolver 36 pass/4 skip | `evidence/script-tests.log`, `evidence/ripgrep-binary.log` |
| 6 | Integration tests | **FAILED** | task + event-feed 13 pass; session-create 1 pass/1 fail (POSIX path fixture on Windows); search resolver pass | `evidence/integration-*.log`, `evidence/session-create-alone.log` |
| 7 | Security tests | **BLOCKED** | Full gate: 367 pass / 40 fail / 90 skip, all sandbox, before the launcher existed. With the launcher: 43 pass / 2 skip / 0 fail, then `tool-shell` timed out with no verdict | `evidence/security-gate-report.md`, `evidence/security-sandbox-rerun-report.md` |
| 8 | CLI build | **NOT RUN** | Not attempted under the memory pressure that failed typecheck | — |
| 9 | Desktop build | **NOT RUN** | Same reason; Electron `44.9.1` is installed | — |
| 10 | Electron end-to-end | **NOT RUN** | Needs the production app build and a built desktop app | — |
| 11 | Packaged application | **BLOCKED** | No compiled CLI and no `win-unpacked` desktop artifact; the stage names both commands | pipeline source |
| 12 | Process and resource cleanup | **PASSED** | Snapshot before/after: no new OpenBots process, temporary directory or sandbox drive | `evidence/cleanup.out` |

## Stage coverage of the required pipeline

| Required capability | Implemented | Where |
| --- | --- | --- |
| Environment preflight | yes | stage 1, `script/environment-doctor.ts` |
| Dependency verification | yes | stage 2 |
| Lint | yes | stage 3 |
| Type checking | yes | stage 4 |
| Unit tests | yes | stage 5 |
| Integration tests | yes | stage 6 (server session admission, inbox ordering, task lifecycle, event feed, search) |
| Security tests | yes | stage 7, with the CI launcher prerequisite |
| CLI build | yes | stage 8 |
| Desktop build | yes | stage 9 |
| Electron e2e | yes | stage 10 |
| Packaged application | yes | stage 11 (BLOCKED until artifacts exist) |
| Process and resource cleanup | yes | stage 12 |
| Human-readable report | yes | `--markdown`, default `.audit/verify-local.md` |
| Machine-readable report | yes | `--json`, schema version 2 |
| PASSED/FAILED/BLOCKED/SKIPPED/NOT RUN | yes | every result carries one; unselected stages are recorded as NOT RUN |

## Consistency of sequential and parallel execution

- All stages execute sequentially by design; `--concurrency` only lowers package parallelism inside turbo.
- The typecheck run above used `--concurrency=1`. The default is `3`, matching CI.
- The observed failures (allocator panic, compiler OOM) are host-memory dependent, not concurrency
  dependent: the compiler ran one package at a time and still exhausted the commit limit.
- A side-by-side sequential/parallel comparison of the full matrix was **NOT RUN** on this host, because
  the sequential run already fails the memory prerequisite. This is recorded as a limitation rather than
  claimed as a pass.
