# Defect tracker — WP-R01 environment failures

Classifies each reported environment failure against evidence produced on this host from `origin/main`
(`397d35da`) in the isolated worktree `.worktrees/OB-repo-verification`. A classification without a
reproduction command is marked **unverified**.

| ID | Reported issue | Reproduced? | Evidence | Classification | Owner |
| --- | --- | --- | --- | --- | --- |
| ENV-01 | Node.js version incompatibility | Not reproduced | `node --version` → `v24.14.1`; root `engines.node` is `>=22.12.0` | Environment configuration (host was below the range before; now satisfied) | Host |
| ENV-02 | Missing `rg.exe` | **Yes** | `command -v rg` → absent; `packages/core/src/ripgrep/` has no packaged binary; the doctor reports `ripgrep FAIL` | Environment configuration | Host |
| ENV-03 | Missing `pwsh` | **Yes** | `command -v pwsh` → absent; in-box Windows PowerShell `5.1.26100.9818` present; doctor reports `powershell-core FAIL` on Windows | Environment configuration | Host |
| ENV-04 | Missing Electron runtime | Not reproduced after install | `packages/desktop/node_modules/electron/package.json` resolves to `44.9.1`; doctor reports `electron PASS` | Dependency configuration (dependency was not installed in the earlier checkout) | Host |
| ENV-05 | Oxlint allocator or memory panic | **Yes** | `bunx oxlint` on four files → `thread 'tokio-rt-worker' panicked … Insufficient memory to create fixed-size allocator pool`, exit `9`/`127`, reproduced four times, including `--threads=1` on a single file at 2.6 GiB free | Resource limitation | Host |
| ENV-06 | TypeScript compilation out-of-memory | See `TEST-EVIDENCE.md` | Full `typecheck:tsc --concurrency=1` result recorded there | Resource limitation (when reproduced) | Host |
| ENV-07 | Development port collision | Not reproduced | Doctor probes 3000 and 6006: both free; no listener on the earlier service port | Environment configuration | Host |
| ENV-08 | Storybook startup and warmup failure | Not verified | The Storybook workflow still targets `dev` (see `RELEASE-BLOCKERS.md`); no local Storybook run in WP-R01 | Test infrastructure defect (workflow target) | Separate WP |
| ENV-09 | CLI build failure affecting desktop build | See `TEST-EVIDENCE.md` | `bun run script/build.ts` result recorded there | Unverified until the build stage runs | Host / separate WP |
| ENV-10 | Bun dependency resolution and linker failures | **Yes** | `bun install --frozen-lockfile` → `ENOENT: No such file or directory: failed to link package: @sentry/server-utils@10.73.0 (copyfile)`, `Failed to install 1 package`, exit `1`; `bun install --frozen-lockfile --dry-run` exits `0`; no source imports `@sentry/node` | Dependency configuration / upstream Bun linker defect, no observed runtime impact | Upstream Bun |
| ENV-11 | Missing packaged CLI executable | **Yes** | `packages/cli/dist/<target>/bin/openbots.exe` absent before a build; the packaged stage reports BLOCKED with the exact build command | Dependency configuration (artifact not built) | Host |
| ENV-12 | GitHub CLI or PR creation limitations | **Yes** | `command -v gh` → absent | External blocker | Host |
| ENV-13 | CI execution and billing restrictions | **Unverified** | No Actions run can be inspected without `gh`; the repository defines `check.yml` and `test.yml` for `main` | External blocker | Repository owner |

## Root causes

| ID | Root cause | Repository change justified? |
| --- | --- | --- |
| ENV-02 | The search suite resolves ripgrep from `PATH`, the packaged resource, or a runtime download cache; none exists on this host and CI installs it explicitly | No. The doctor reports it and the search step is failed, not skipped |
| ENV-03 | PowerShell Core is a separate installation from in-box PowerShell 5.1; CI runner images include it | No. The doctor reports it and the affected suites skip themselves |
| ENV-04 | `node_modules` was absent in the earlier checkout; the lockfile already pins Electron `44.9.1` | No. `bun install --frozen-lockfile` resolves it |
| ENV-05 | oxlint allocates a fixed-size pool before linting; the allocation fails against the Windows commit limit. `--threads=1` on one file still panicked, so the thread flag is not a sufficient lever here | No. Free memory or a larger host is required; no repository setting was changed to hide it |
| ENV-10 | Bun's copyfile linker fails on one transitive package (`@sentry/server-utils@10.73.0`); the failure is reported but does not abort the rest of the install | No. The lockfile stays untouched; the impact is recorded (no source imports the missing path) |
| ENV-11 | Binary artifacts are build outputs and are not committed | No. The packaged stage names the exact command and reports BLOCKED |

## Rules applied

- No test was skipped, weakened or mocked to obtain a result.
- No lockfile, linker, Git hook or security control was changed.
- The doctor is read-only and never terminates a process or deletes a file.
