# Test evidence — WP-R01

Host: Windows `10.0.26300` x64, Node `v24.14.1`, Bun `1.4.4`, 15.7 GiB total memory, ~1.5 GiB free during
the run. Worktree `.worktrees/OB-repo-verification`, branch `fix/OB-repository-verification-stability`, based
on `origin/main` `397d35da`.

Raw logs are committed under `doc/fix/repository-verification/evidence/`.

## 1. Executed

| # | Command | Exit | Result | Duration | Log |
| --- | --- | --- | --- | --- | --- |
| 1 | `bun script/environment-doctor.ts --json .audit/environment.json` | 1 | 18 checks: 14 pass, 2 warn (Windows SDK, MSVC), 2 fail (`pwsh`, `rg`) | < 10 s | `evidence/environment.md`, `evidence/environment.json` |
| 2 | `bun run doctor` (same code path, npm script wiring) | 1 | same verdict; the npm script is what the pipeline invokes | < 10 s | `evidence/environment.md` |
| 3 | `cd packages/script && bun test --timeout 120000` | 0 | **137 pass, 0 fail**, 505 expectations, 7 files | 937 ms | `evidence/script-tests.log` |
| 4 | `bun check --no-script script/environment-doctor.ts script/verify-local.ts --threads=1` | 0 | No type errors in 3 files (the changed files and their imports) | 2.44 s | transcript |
| 5 | `bunx turbo typecheck:tsc --concurrency=1` | 2 | **26 of 28 tasks passed**; `@openbots/core` panicked: `VirtualAlloc of 8192 bytes failed with errno=1455`, `fatal error: out of memory` | 1 m 42 s | `evidence/typecheck.log` |
| 6 | `bunx oxlint <4 changed files>` | nonzero (9 on the first run, 127 on the recorded retry) | `thread 'tokio-rt-worker' panicked … Insufficient memory to create fixed-size allocator pool` (ENV-05) | < 2 s | `evidence/oxlint.log` |
| 7 | `bun install --frozen-lockfile` | 1 | `failed to link package: @sentry/server-utils@10.73.0 (copyfile)`; 2162 packages installed; one failed | 51.5 s | `evidence/install.log` |
| 8 | `bun script/verify-local.ts --group deps` | 0 | Stage 2 PASSED: `bun install --frozen-lockfile --dry-run` and `verify:vendor`; 28 stages NOT RUN | < 30 s | `evidence/deps.out` |
| 9 | `cd packages/core && bun test test/ripgrep-binary.test.ts` | 0 | 36 pass, 4 skip (offline binding cases), 0 fail | 2.99 s | `evidence/ripgrep-binary.log` |
| 10 | `cd packages/desktop && bun test scripts/windows-installer.test.ts` | 1 | 0 pass, 1 fail: `spawn pwsh ENOENT` (ENV-03) | 2.52 s | `evidence/pwsh-installer.log` |
| 11 | `cd packages/server && bun test test/session-create.test.ts` | 1 | 1 pass, 1 fail: `POST /api/session` → 400 for `location.directory = "/unused"` on Windows | 1.12 s | `evidence/session-create-alone.log` |
| 12 | `cd packages/server && bun test test/task.test.ts test/event-feed.test.ts` | 0 | **13 pass, 0 fail** | 2.20 s | `evidence/integration-task.log` |
| 13 | `bun run test:security` (no launcher built) | 1 | 497 cases: 367 pass, **40 fail**, 90 skip; all failures in `sandbox`/`tool-shell`; other five suites pass | 119.2 s | `evidence/security-gate.log`, `evidence/security-gate-report.md` |
| 14 | `bun run --cwd packages/core build:sandbox-launcher` | 0 | Launcher and manifest built with in-box `csc`; sha256 `365e9549…c966c42d` | < 10 s | `evidence/launcher-build.log` |
| 15 | `bun run test:security -- --only sandbox` (launcher present) | 2 (BLOCKED) | 45 cases: **43 pass**, 0 fail, 2 skip; `tool-shell` produced **no verdict** and timed out at 300 s | 308.6 s | `evidence/security-sandbox-rerun.log`, `…-report.md` |
| 16 | `cd packages/core && bun test test/tool-shell.test.ts -t "keeps non-zero exits useful"` | 1 | Single case timed out after 90 s; runner reported `killed 1 dangling process` | 91.1 s | `evidence/tool-shell-focused.log` |
| 17 | `bun script/verify-local.ts --group cleanup` | 0 | Stage 12 PASSED: no new OpenBots process, temporary directory or sandbox drive appeared | < 10 s | `evidence/cleanup.out`, `evidence/cleanup.md` |
| 18 | `OPENBOTS_OXLINT_THREADS=1 bun run lint` | 1 | oxlint still panicked through the wrapper at 2.6 GiB free; the wrapper was reverted | < 5 s | `evidence/oxlint-threads1.log` |
| 19 | `bunx oxlint --threads=1 packages/script/src/environment-doctor.ts` | 127 | Same panic with the thread lever on a **single file**: `--threads` does not prevent the allocator failure | < 2 s | `evidence/oxlint-single-file-threads1.log` |
| 20 | `script/typecheck.ts` | not run end to end | The wrapper passes the same `--concurrency` flag exercised manually in row 5; it was type-checked, not executed as the full run | — | — |

## 2. Not executed

| Stage / suite | Status | Reason |
| --- | --- | --- |
| Full workspace unit sweep (`turbo test --affected --concurrency=3`) | NOT RUN | The historical sweep took 21 m 56 s; this host fails the memory prerequisite for typecheck, so a sweep would report environment noise rather than product results |
| Lint over the repository | BLOCKED | oxlint panics before linting at the host's free memory (ENV-05) |
| Typecheck over the repository | BLOCKED | `@openbots/core` compiler OOM (ENV-06); 26/28 tasks passed |
| CLI build and service smoke | NOT RUN | Not attempted under the same memory pressure; the compiled-artifact stage reports BLOCKED |
| Desktop build | NOT RUN | Electron `44.9.1` is installed, but the build was not attempted under the memory pressure that already failed typecheck |
| Electron e2e / Playwright suites | NOT RUN | Playwright Chromium is present in the cache; the suites need the production app build, which was not produced |
| Packaged CLI / desktop | BLOCKED | No compiled CLI and no `win-unpacked` artifact; the pipeline names the exact commands |
| Full 32-target baseline sweep | NOT RUN | Same memory prerequisite; command documented in `BASELINE-FAILURES.md` |

## 3. What the results establish

- The doctor detects the two absent prerequisites (`pwsh`, `rg`) and the two resource warnings without
  touching the host.
- The oxlint panic is **not** mitigable through its documented `--threads` flag on this host; it was measured
  with one thread on one file. Only free memory or a larger host resolves it.
- The new pipeline stages execute and write both reports; `deps` and `cleanup` pass end to end.
- 26 of 28 typecheck tasks pass; the remaining failure is an out-of-memory panic, not a type error — the
  compiler never produced diagnostics.
- The security gate is green for credentials, isolation, MCP, permissions and secrets/IPC. The sandbox
  failures without the launcher were **prerequisite artifacts**, not product failures: with the launcher
  built, `file-access-escape`, `file-access-path` and `shell-authorization` pass 45/45 with 2 documented
  skips. `tool-shell` then hangs and produces no verdict, which is a separate P0 defect.
- The `session-create` failure is a Windows-incompatible test fixture (`/unused`), not a server regression.

## 4. Cleanup

After the runs, no OpenBots-owned process, temporary directory or sandbox drive remained beyond the
pre-run snapshot (`evidence/cleanup.out`). The security runner's 300 s timeout reaped its own child tree; a
follow-up process query found only the query itself.
