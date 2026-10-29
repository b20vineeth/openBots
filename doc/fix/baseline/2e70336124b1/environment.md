# Baseline execution environment — `2e70336124b1`

Recorded for WP-03.04. Machine-readable equivalents live in `baseline.json` (`preflight`) and
`summary.json` (`environment`). This file adds the probes and the safety preflight that the runner does
not capture on its own. No production code, test or configuration was changed to produce this run.

## 1. Repository state at execution

| Field | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `2e70336124b1fd29b9b432cd156400d7595d2fb6` (`2e70336`) |
| Working tree | dirty — 12 entries recorded by the runner's preflight |
| Command | `bun script/report-baseline.ts --run --timeout 1200` (repository root) |

The 12 dirty entries are the 11 pre-existing WP-03 planning/evidence/runner paths (2 modified, 9
untracked) **plus** `doc/fix/baseline/` itself, which was created immediately before the run so the
execution log could be captured beside the artifacts. The baseline therefore describes HEAD `2e70336`
**plus** the uncommitted WP-03 tooling; it does not describe a clean commit, and no target executes any of
that tooling except `@opencode/script#test`, which is the package the runner lives in.

## 2. Host

| Field | Value |
| --- | --- |
| OS | Microsoft Windows `10.0.26300.9711` (x64) |
| Platform / arch (runtime) | `win32` / `x64` |
| Total memory | 16,876,888,064 bytes (16,095 MiB as reported by `os.totalmem()`) |
| Free physical memory | ≈ 2,777 MiB before the run; 2,700–3,150 MiB sampled during it |
| Bun | `1.4.4` |
| TypeScript (root `node_modules`) | `6.0.2` (`typescript` catalog alias) |
| Node (used only by this evidence tooling) | `24.14.1` |

Free memory was under 3 GiB of 16 GiB for the whole run. Targets ran sequentially, one Bun process tree
at a time, so the peak observed bun working set was ~560 MiB plus children. No target was killed by the
OS and no run recorded an out-of-memory error.

## 3. Execution window

| Field | Value |
| --- | --- |
| Started | `2026-10-28T05:32:13Z` |
| `baseline.json` written | `2026-10-28T05:54:09Z` |
| Wall clock | 21 min 56 s |
| Sum of recorded target durations | 1,314,201 ms |
| Targets | 32 discovered, 32 selected, 32 executed |
| Per-target timeout | 1200 s (no target timed out) |

## 4. Capability probes

These probes were run before or beside execution and are the only basis on which a failure is
attributed to the environment. Absent capabilities were never used to skip a target.

| Capability | Probe | Result |
| --- | --- | --- |
| External network | runner probe of `registry.npmjs.org/-/ping` | **available** |
| Playwright browsers | `PLAYWRIGHT_BROWSERS_PATH` / `.playwright-browsers` | **absent** (`browsers: false`) |
| Playwright targets in the matrix | discovery (`--list`) | **none** — no discovered `test` leaf invokes `playwright test`; `app#test:browser` is a Bun/happydom suite |
| `rg` on `PATH` | `which rg` | **absent** |
| Packaged ripgrep | `packages/core/src/ripgrep/` listing | **no binary** — only `archive.ts`, `binary.ts`, `binding.ts`, `release.ts`, `licenses/` |
| ripgrep cache under the runner's isolated home | failure message names `…\Temp\oc-H9WuQP\.cache\opencode\bin\ripgrep\15.1.0-…` | **absent** (fresh temp home per run) |
| `pwsh` (PowerShell Core) | failure message `Executable not found in $PATH: "pwsh"` | **absent** (Windows PowerShell 5.1 is present; `pwsh` is not) |
| `hg` (Mercurial) | `which hg` | **absent** — `vcs-hg.test.ts` declares `Bun.which("hg") ? describe : describe.skip` |
| GNU exec environment / real shell oracle | declared Windows skips in source | **not available on `win32`** |
| Display | not required by any discovered target | not probed beyond the above |

`os.homedir()` respects `USERPROFILE`, and the core runner sets `USERPROFILE`, `HOME`,
`OPENCODE_TEST_HOME`, `TMP`, `TEMP` and the `XDG_*` variables to a throwaway home. Two discovery paths
still reached the **real** developer profile during this run (`C:\Users\Vineeth\.claude`), which is
recorded as evidence in [WP-03-04.md](../../evidence/WP-03-04.md) §4.3 — it is the realisation of the risk
D-WP03-6 named.

## 5. Safety preflight (static, before execution)

The repository's own test suites are the subject of the run, so the scan below only looks for behaviour
that would escape the workspace or the isolated home. It found none.

| Pattern scanned in `packages/**`, `services/**` | Result |
| --- | --- |
| `taskkill`, `pkill`, `killall`, `schtasks`, `reg add`, `sc create`, `Start-Process` | none |
| `rmSync` / `execSync` / `rm -rf` | 11 files matched; every removal targets a temporary root created by the test — `mkdtemp` roots (`desktop/src/main/service/cli-stages.test.ts`, `desktop/src/main/storage/legacy.test.ts`, `tui/test/context/storage.test.ts`, `util/test/global.test.ts`, `core/test/ripgrep-binary.test.ts`, `core/test/shell-scan/oracle.test.ts`) or `${tmpdir}-worktree` (`core/test/project.test.ts`). The remaining matches (`core/test/config/policy.test.ts`, `core/test/shell-scan/{adversarial,scan}.test.ts`) are literal `rm -rf /` strings used as scanner fixtures, never executed |
| Electron GUI launch | none; `desktop` tests `mock.module("electron", …)` |
| Service registration / updater install | `cli` service tests use `isolatedEnv()` with a temporary `HOME`; updater tests spawn package-manager shims only |
| Non-loopback `fetch` | present as literals (`https://example.test`, `https://a.test`) but served by recorders/mocks or a local server; `core` additionally installs a loopback-only `fetch` guard |
| Dependency installation | none observed; no test calls `bun install` against the workspace |

Consequently no target was skipped on safety grounds. Two targets spawn long-lived children
(`@openbots/cli#test` managed-service tests, `@openbots/core#test` ripgrep/PTY tests); both completed
inside the timeout.

After the run, no process or listener attributable to the baseline remained. Five `bun.exe` processes and
the listener on `127.0.0.1:28895` (`openbots … serve --service`, PID 23996) were still present, but their
recorded start times are 2026-10-26/27 — the developer's pre-existing background server and dev servers,
not baseline children. The six `/tmp/opencode-core-test-*` directories present afterwards are dated
2026-10-27 22:39, also before the run. The baseline used isolated homes and ports and did not disturb
them.

## 6. Artifacts in this directory

| Path | Contents |
| --- | --- |
| `baseline.json` | runner output: preflight, 32 per-target records, totals |
| `summary.json` | report output: target and case totals, per-target case counts, 93 failures, warnings |
| `summary.md` | human-readable report |
| `raw/<id>.xml` | junit per target (32) |
| `raw/<id>.log` | captured stdout/stderr per target (32) |
| `raw/<id>.json` | per-target runner record (32) |
| `run-console.log` | the runner's own stdout, including the start timestamp and final exit code |
| `environment.md` | this file |

Secret scan over the whole directory for `sk-…`, `ghp_…`, `AKIA…`, `-----BEGIN`, `Bearer …`: no matches.
Logs contain developer paths and test names only.
