# WP-03 — Test Baseline (plan)

**Date:** 2026-10-28
**Branch / HEAD:** `main` / `2e70336` (WP-03.02–WP-03.04 were implemented and executed on top of it, and
WP-03.05 verified those artifacts; the change set is uncommitted)
**Status:** **WP-03 COMPLETE — WP-03.01–WP-03.06 delivered.** Audit and plan, runner, report layer, the
first real baseline run (`doc/fix/baseline/2e70336124b1/`, see [WP-03-04.md](../evidence/WP-03-04.md)), its
verification ([WP-03-05.md](../evidence/WP-03-05.md)) and the phase-B exit gate
([WP-03-06.md](../evidence/WP-03-06.md)): every one of the 93 failing cases carries a defect id, an owner and
a reason in `triage.json`, and all 1,187 skipped cases are explained by 37 source-backed conditions. No
failure was allowlisted, no test outcome changed, and the measured counts are unchanged at 25 pass / 7 fail
targets and 14,190 pass / 93 fail / 1,187 skip cases. Package installation and browser downloads remain
unauthorised; no test or script was edited.
**Canonical scope:** [PLANNING-QUEUE.md](./PLANNING-QUEUE.md) §2 `WP-03`; [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md)
§2 `WP-03`; issue **OB-003** in [TRACEABILITY-MATRIX.md](./TRACEABILITY-MATRIX.md).
**Master status view:** [MASTER-IMPLEMENTATION-TIMELINE.md](./MASTER-IMPLEMENTATION-TIMELINE.md).
**Prerequisite evidence:** [WP-01.md](../evidence/WP-01.md) — typecheck gate restored, re-verified on this
tree (`packages/server` `tsc -b` exit 0, 2026-10-28).

> **What this plan is for.** The audit could not state how many tests pass, because nobody could reproduce
> the numbers: no artifact recorded which command ran, on which tree, with which skips. WP-03 produces that
> artifact — one runner, one directory per commit, every failing or skipped test given an owner and a reason.
> It does not make a single test green, and it does not change a test, a script or a Bun configuration.

---

## 1. Scope

### 1.1 In scope

1. A read-only runner that discovers every test target the repository actually declares, runs it the way the
   repository declares it, and stores raw output plus a machine-readable result.
2. A classification for every test: passed, failed, skipped (declared), known failure (triaged, owned),
   environment-dependent, or not executed.
3. One artifact directory per commit under `doc/fix/baseline/<sha>/`, with a human summary.
4. An explicit record of what this host **cannot** run — macOS cells, Playwright suites without browsers,
   4 GB hardware, Windows ARM64 — reported as not executed, never as passed.

### 1.2 Out of scope

- Fixing any failing test, adopting or dropping a suite, or changing a package's test script.
- Installing Playwright browsers, system packages or dependencies.
- Performance benchmarking (WP-18) and memory accounting (WP-04).
- Replacing CI. The baseline is a local, reproducible snapshot; CI stays `test.yml` as written.

---

## 2. What exists today (verified in this audit)

### 2.1 Execution entry points

| Layer | Mechanism | Detail |
| --- | --- | --- |
| Package manager | `packageManager: "bun@1.4.4"` | Bun `1.4.4` is the runner for every unit suite |
| Root test guard | `package.json` → `"test": "echo 'do not run tests from root' && exit 1"` **and** root `bunfig.toml` → `[test] root = "./do-not-run-tests-from-root"` | Root-level discovery is deliberately empty (the directory does not exist). Tests run **per package**, never from the root |
| Workspaces | `packages/*`, `packages/openbots/*`, `packages/plugins/*`, `services/*`, `packages/console/*`, `packages/stats/*` | **31 packages declare a `test` script**: 25 top-level, plus `packages/openbots/ui`, `packages/console/app`, `packages/stats/app`, `packages/stats/core`, `services/changelog`, `services/update` |
| Orchestrator | `turbo.json` task `test` (`dependsOn: ["transit"]`, `outputs: []`) | No artifacts are produced or cached. `@openbots/desktop#test` sets `cache: false`. Turbo is a scheduler here, not a reporter |
| CI unit | `.github/workflows/test.yml` → `GITHUB_ACTIONS=false bun turbo test --affected --concurrency=3` | Linux **and** Windows, `timeout-minutes: 20` |
| CI browser | `test.yml` → `e2e-suite` matrix | Playwright app e2e (`app-1`, `app-2` shards), `session-ui-components`, `app-components`, service-worker suite; artifacts uploaded as `playwright-*` |
| CI gate | `.github/workflows/check.yml` | Lint + `typecheck:tsc` + changed-file lint only. **CI's `check` job runs no tests** |
| Reporting | none | No junit, no coverage, no result artifact anywhere in `.github/`, `script/`, `turbo.json` or `package.json` |

Bun `1.4.4` supports `--reporter=junit` together with `--reporter-outfile=<path>`, and `--coverage-reporter`.
The repository never uses either, so the junit path in the master plan is available but unproven here.

### 2.2 Non-uniform test commands

The 31 `test` scripts are not interchangeable. This is the reason the runner must be **script-driven**, not
`bun test`-driven:

| Shape | Packages | Consequence for a baseline |
| --- | --- | --- |
| Plain | `ai`, `cli`, `client`, `codemode`, `desktop`, `function`, `gui-extensions`, `http-recorder`, `httpapi-codegen`, `latex`, `merman`, `plugin-browser`, `plugin`, `protocol`, `schema`, `script`, `sdk`, `server`, `session-ui`, `simulation`, `theme`, `tui`, `util`, `openbots/ui`, `console/app`, `stats/app`, `stats/core`, `changelog`, `update` | `bun test [--timeout N] [--only-failures]` |
| **Custom runner** | `packages/core` → `bun run script/test.ts` | Spawns `bun test --only-failures --timeout=30000` with a temp `HOME`/`XDG_*`/`TMPDIR`, `openbots_DB=:memory:`, and every `*_API_KEY`/`*_TOKEN`/`*_SECRET`/`*_PASSWORD` variable stripped. Extra arguments are forwarded to the child via `process.argv.slice(2)` |
| **Composite** | `packages/app` → `bun run test:unit && bun run test:browser` | Only the **second** command would receive appended args, so a composite script cannot be instrumented by appending flags |
| Flag-bearing | `app#test:unit` (`--conditions=solid`, two `--preload`, `--isolate`, `./src`) | Appending `--reporter` to a script that already pins flags is unverified and must be proven, not assumed |
| **Playwright** | `app#test:e2e`, `app#test:e2e:built`, `app#test:components`, `app#test:service-worker`, `session-ui#test:components` | Need downloaded browsers and a display; produce their own `playwright-report/` + `test-results/` |

### 2.3 Observed scale and skip surface

| Measure | Count |
| --- | --- |
| Unit test files (`*.test.ts`, `*.test.tsx`) | **1,136** (`core` 277, `tui` 183, `app` 174, `ai` 143, `cli` 52, …) |
| Playwright specs (`*.spec.ts`) | **119** |
| Files containing a skip form (`test.skip`, `describe.skip`, `skipIf`, `describeIf`) | 28 |
| Files with platform conditionals (`process.platform`) | 60 |
| Test files inside `services/` | 3 |

Network behaviour is already partly bounded: `packages/core/test/lib/effect.ts` refuses non-loopback
`fetch` calls, so a core suite that needs the internet fails loudly rather than silently hanging. Other
packages have no such guard, which is why "the network was available" must be recorded per run.

### 2.4 The gap OB-003 actually describes

1. No artifact records `HEAD`, branch, dirty state, Bun/TS versions, or the command that produced a number.
2. No per-test result exists — only a terminal summary that scrolls away, plus `--only-failures`, which
   hides passes in most packages.
3. No taxonomy distinguishes "broken", "declared skip", "no browser installed" and "never ran", so every
   "N failing" claim in the audit is unattributable.
4. CI runs tests only on `--affected` packages, so a fresh checkout has no full-coverage evidence at all.
5. `doc/fix/baseline/` and `script/report-baseline.ts` do not exist.

---

## 3. Classification model

Every discovered **target** (leaf script, see §4.2) and every **test case** inside it gets exactly one status.

| Status | Assigned when | Evidence required |
| --- | --- | --- |
| **PASSED** | The case ran and reported no failure, error or skip | junit `<testcase>` with no failure/error/skipped child, **or** console summary when junit is unavailable for that target |
| **FAILED** | The case ran and reported a failure or error, and is neither allowlisted nor environment-attributable | junit `<failure>`/`<error>` with message, or the console failure block |
| **SKIPPED** | The suite declared the skip (`test.skip`, `describe.skip`, `skipIf`, `describeIf`) or the runner applied a documented filter | junit `<skipped>` with its message; a skip without a message is recorded as `skipped (no reason given)` and still counts as a gap |
| **KNOWN FAILURE** | A **FAILED** case matches an entry in `known-failures.json` (package, test id, owner WP, reason, review date) | The allowlist entry itself. Never used to make a run green, and never seeded by this plan |
| **ENVIRONMENT-DEPENDENT** | The case failed or could not run because a **probed** capability is absent or different: Playwright browser missing, display absent, macOS-only or ARM64-only cell, non-loopback network required, 4 GB hardware required | A capability probe recorded in preflight that says the capability is absent, plus a failure whose message names that capability. Attribute only the specific cases the message identifies |
| **NOT EXECUTED** | The target never ran: no browser, target outside this host's platform, target timed out before starting, or no test script declared | A preflight entry for the target with the reason; every unrun matrix cell appears here |

**Precedence**, highest first: `NOT EXECUTED` (target level) → `ENVIRONMENT-DEPENDENT` → `KNOWN FAILURE` →
`FAILED` → `SKIPPED` → `PASSED`.

**Package roll-up** (any one row per package):

| Package status | Rule |
| --- | --- |
| `FAILED` | at least one case is `FAILED` |
| `ENVIRONMENT-DEPENDENT` | no `FAILED` case, at least one environment-dependent case or target |
| `PARTIAL` | no `FAILED` case, at least one target `NOT EXECUTED` |
| `PASSED` | every declared target ran and every case is `PASSED` or `SKIPPED` |
| `BLOCKED` | every declared target is `NOT EXECUTED` |

**As implemented in WP-03.03**, the recorded statuses are `pass`, `fail`, `skip`, `not-run` and
`execution-error`; `KNOWN FAILURE` is an attribute of a failing case rather than a sixth status, so a known
failure can never be counted as a pass, and `ENVIRONMENT-DEPENDENT` is applied during WP-03.04 triage when a
failed capability probe exists to justify it.

Two rules keep the taxonomy honest:

- **No failure may be attributed to the environment without a failed-in-the-same-run probe.** "It usually
  needs a browser" is not evidence.
- **`KNOWN FAILURE` entries are created only during triage**, with an owner work package and a reason. A
  baseline that allowlists what it finds is a baseline that reports nothing.

---

## 4. Runner design

### 4.1 Shape

One script, `script/report-baseline.ts`, run from the repository root with Bun. No new dependency, no
`try`/`catch` scaffolding around Bun APIs, no shell string assembly — targets are executed as argv arrays.

```mermaid
flowchart LR
    P["Preflight<br/>HEAD, branch, dirty list,<br/>Bun/TS versions, OS, RAM,<br/>network + browser probes"] --> D["Discovery<br/>read root workspaces,<br/>read each package.json,<br/>expand leaf scripts"]
    D --> E["Execution<br/>one leaf target at a time,<br/>junit + console capture,<br/>per-target timeout"]
    E --> C["Classification<br/>taxonomy + allowlist +<br/>capability matrix"]
    C --> R["Artifacts<br/>baseline.json, SUMMARY.md,<br/>raw/*.xml, raw/*.log"]
```

### 4.2 Discovery (no hardcoded package list)

1. Read root `package.json` → `workspaces.packages` and expand the five patterns.
2. For each workspace package, read `package.json` → `scripts`.
3. Expand composites: a script matching `a && b` (or `a; b`) is split into its leaf scripts. `app#test`
   becomes `app#test:unit` and `app#test:browser`; `core#test` stays one leaf because it is a single
   `bun run script/test.ts` invocation that itself forwards args.
4. Classify each leaf by shape: Bun unit, custom runner, Playwright config.
5. Record the target id as `<package>#<script>` — stable across runs, so counts are comparable.

Discovery output is a manifest; `--list` prints it and exits **without running any test**. That gives a
reviewable step before anything executes.

### 4.3 Execution

- `bun run --cwd <packageDir> <script> -- --reporter=junit --reporter-outfile=<abs path>` for Bun leaves.
  Bun appends script arguments at the end of the command, which is why composites are expanded first and why
  arg forwarding must be proven on one small package before the full run (D-WP03-1).
- `core#test` forwards its args through `script/test.ts` to the child `bun test`; the same flag shape applies.
- Playwright targets accept `PLAYWRIGHT_JUNIT_OUTPUT_NAME` / `--reporter=junit`; they are executed only when
  `--include-browser` is passed **and** the browser probe succeeded. Default: recorded `NOT EXECUTED`.
- Sequential, one target at a time: the baseline measures the repository, not the machine's scheduler.
  Per-target timeout 20 minutes (CI's unit budget); a timed-out target is `NOT EXECUTED` with the timeout
  recorded, never `FAILED`.
- No retries. A retry turns a flaky test into a passing one and destroys the evidence the run exists for.
- No `--affected`, no `--bail`, no turbo. `--affected` needs a base SHA and silently omits packages — the
  exact blind spot OB-003 describes.
- Resumability: `--only <pkg|target>` runs one target; `--resume` skips targets that already have a result
  file for the same SHA and records them as reused.

### 4.4 Preflight record (per run)

| Field | Source |
| --- | --- |
| `head`, `branch`, `dirty[]`, `dirtyCount` | `git rev-parse HEAD`, `git branch --show-current`, `git status --porcelain` |
| `bun`, `typescript`, `platform`, `arch`, `osRelease`, `totalMemory` | `bun --version`, root `package.json` catalog, `process.platform/arch`, `os.*` |
| `network` | probe of an external host; recorded as available/unavailable, never used to skip silently |
| `capabilities` | `playwright` (browser cache present?), `display`, `platformCells` (macOS/ARM64/Linux), `hardware` (RAM tier) |
| `env` | only the flags that change behaviour (`CI`, `GITHUB_ACTIONS`, `openbots_*`); **no values of any secret-shaped variable** |

### 4.5 Secret and privacy handling

- Inherit the core runner's rule: strip `*_API_KEY`, `*_AUTHORIZATION`, `*_TOKEN`, `*_SECRET`,
  `*_PASSWORD`, `*_CREDENTIALS` from anything that is recorded.
- Never dump the environment. Logs are the child's stdout/stderr, capped per target (2 MiB) with an explicit
  truncation marker.
- Artifacts are reviewed before they are committed; a log containing a secret is deleted and the target is
  re-run rather than committed redacted. Test names and failure messages are kept — they are the point.

### 4.6 Artifact layout

```
doc/fix/baseline/<sha12>/
  baseline.json          # runner output: preflight, per-target status, exit code, duration, raw paths
  summary.json           # report output: totals, per-target case counts, failures, warnings
  summary.md             # human view: environment, totals, target table, failures, unrun list, warnings
  raw/<pkg>#<script>.xml # junit, when the reporter produced one
  raw/<pkg>#<script>.log # console output, truncated at the cap
  raw/<pkg>#<script>.json# per-target runner record (also the --resume source)
  known-failures.json    # optional allowlist; present only when an entry is genuinely agreed
```

`summary.json` stores counts as integers and durations in milliseconds; `summary.md` renders milliseconds.
Report generation is deterministic: `summary.json` carries the run's `generatedAt` from `baseline.json`
rather than the wall clock, targets and cases are sorted, and the same inputs produce byte-identical files.
No symlink "latest" pointer (Windows portability); the timeline names the current directory.

### 4.7 Report content

`summary.md` carries, in order: the commit, branch, generation time and host; target totals
(`pass | fail | skip | not run | execution error`) and case totals (`total | pass | fail | known | new |
skip`); a per-target table (`package | target | status | cases | pass | fail | skip | known | duration`);
new failures with `file:line` and message; known failures with their owning work package; every skipped,
not-run and execution-error target with its reason; consistency warnings; and the raw-output paths. A
failure is new unless a documented allowlist entry matches it — the allowlist can never turn a failing case
into a pass. Unknown owners remain visible as new failures rather than being buried in a table.

---

## 5. Tasks

Effort is one engineer, from this audit; the queue's 1–2 day estimate covers 03.01–03.03, and the execution
window adds machine time.

### WP-03.01 — Audit and plan — **COMPLETE**

- **Delivered:** this document; the infrastructure inventory in §2; the taxonomy in §3; the runner design in §4.
- **Verification:** every claim was read from the tree in this audit (§7 lists the exact files), and the
  independent WP-01 gate was re-confirmed on this commit.
- **Effort:** 0.5 d.

### WP-03.02 — Baseline runner implementation — **COMPLETE**

- **Delivered:** [`script/report-baseline.ts`](../../../script/report-baseline.ts) as the entry point and
  [`packages/script/src/report-baseline.ts`](../../../packages/script/src/report-baseline.ts) as the
  implementation, with `--list`, `--run`, `--only`, `--exclude`, `--resume`, `--out`, `--include-browser` and
  `--timeout`. Evidence: [WP-03-02.md](../evidence/WP-03-02.md).
- **Acceptance met:** `--list` enumerates **32 targets in 31 packages** and spawns nothing; the
  `@openbots/util` trial wrote junit + log + exit code + duration inside `--out` only (`97 tests`, `0 fail`,
  1.26 s); **31 focused tests pass**, `tsc --noEmit` exit 0, oxlint 0 problems; D-WP03-1 is answered by
  measurement (§6).
- **Placement deviation:** logic lives in `@openbots/script` because the root `bunfig.toml` test guard makes a
  root-level test unrunnable and CI only runs package tests (measured; see evidence §1.1). The root path remains
  the documented entry point.
- **Effort:** 0.5 d.

### WP-03.03 — Report generation — **COMPLETE**

- **Delivered:** [`packages/script/src/baseline-report.ts`](../../../packages/script/src/baseline-report.ts)
  behind `bun script/report-baseline.ts --report <dir>`, writing `summary.json` and `summary.md` next to the
  run's `baseline.json`. Evidence: [WP-03-03.md](../evidence/WP-03-03.md).
- **Classification:** target statuses `pass`, `fail`, `skip`, `not-run`, `execution-error`; case statuses
  `pass`, `fail`, `skip`. A missing verdict is never a pass: a clean exit with no cases is `not-run`, a
  non-zero exit with no cases or no failing case is `execution-error`, and failures reported alongside exit 0
  are `execution-error` because the suite contradicts itself.
- **Known failures:** only from `<dir>/known-failures.json`, matched on package + test, each entry requiring
  `ownerWP`, `reason` and `addedAt`. An unmatched entry produces a warning, and the allowlist can never turn a
  failing case into a pass.
- **Acceptance met:** 26 new fixture tests (57 with WP-03.02) cover success, failure, skips, execution errors,
  missing or truncated output, total reconciliation, markdown↔JSON agreement, determinism, known-failure
  matching and the write path; `tsc --noEmit` exit 0; oxlint 0 problems; a real report over the
  `@openbots/util` trial shows 97 pass cases and is byte-identical on re-run.
- **Deliberate scope hold:** environment attribution (the plan's `ENVIRONMENT-DEPENDENT` class) is not
  implemented here; it belongs to WP-03.04 triage, where a failed capability probe must accompany it.
- **Effort:** 0.5 d.

### WP-03.04 — Controlled baseline execution — **COMPLETE**

- **Delivered:** [`doc/fix/baseline/2e70336124b1/`](../baseline/2e70336124b1/) — `baseline.json`,
  `summary.json`, `summary.md`, `environment.md`, `run-console.log` and 96 raw files (junit, log and runner
  record for each of 32 targets). Evidence: [WP-03-04.md](../evidence/WP-03-04.md).
- **Measured:** `bun script/report-baseline.ts --run --timeout 1200` at HEAD `2e70336` on Windows
  `10.0.26300.9711` x64 / Bun 1.4.4, 21 m 56 s wall clock. **32/32 targets executed — 25 pass, 7 fail,
  0 skip, 0 not run, 0 execution error; 15,470 cases — 14,190 pass, 93 fail, 1,187 skip.** No Playwright
  target exists in the discovered matrix, so D-WP03-2 needed no browser authorisation.
- **Triage:** 93 failures = 37 proven environment-dependent (30 ripgrep provisioning, 6 developer-profile
  home leak, 1 absent `pwsh`) and 56 diagnosed but `UNOWNED`; 3 additional `desktop` load errors. No
  `known-failures.json` was created, so no failure is reported as passing.
- **Work performed:** run all unit leaves sequentially; leave every Playwright target `NOT EXECUTED` (no browser
  install is authorised, and installs are out of scope); record macOS/ARM64/4 GB cells as `NOT EXECUTED`;
  triage every `FAILED` into `UNOWNED` or an existing work package; review artifacts for secrets before they
  are kept.
- **Acceptance:** every discovered target has a status and a reason where it did not run; zero unexplained
  failures after triage (each is either owned, allowlisted with an owner, or proven environment-dependent);
  `doc/fix/baseline/<sha12>/` contains `baseline.json`, `summary.json`, `summary.md` and `raw/`, with
  `known-failures.json` present only once an entry is genuinely agreed.
- **Depends on:** WP-03.03 ✅; execution authorisation ✅.
- **Effort:** 21 m 56 s of machine time for 32 targets (1,136 unit files), inside the 0.5–1 d estimate and
  above CI's 20-minute-per-OS budget, as predicted.

### WP-03.05 — Verification and timeline closure — **COMPLETE**

- **Delivered:** [WP-03-05.md](../evidence/WP-03-05.md) — 15 independent integrity/consistency checks (17 assertions) re-derived
  from `raw/*.xml` and `raw/*.json` (0 problems), artifact SHA-256 binding, deterministic re-report on a
  copy, and the closure decision. Timeline updated with the measured counts.
- **Verified:** HEAD/branch match the run; no tracked source path changed since execution; 32/32 targets with
  complete artifacts and matching exit codes; 15,470 cases reproduce exactly; all 93 failures listed; JSON and
  Markdown agree row by row; re-running `--report` produced **byte-identical** `summary.json` and
  `summary.md`; focused report tests **57 pass, 0 fail**.
- **Not closed:** the package gate needs owner assignment for 56 pre-existing defects and a way to record
  skip reasons for 1,187 cases. Both are decisions or tooling changes outside this task, so WP-03 stays
  IN PROGRESS rather than claiming a green baseline.
- **Acceptance:** the evidence document names the exact command and HEAD; re-classification is deterministic;
  the timeline states the measured pass/fail/skip/env counts instead of "unknown"; no test outcome was
  altered to close the package.
- **Depends on:** WP-03.04 ✅ (baseline stored at `doc/fix/baseline/2e70336124b1/`).
- **Effort:** 0.25 d.

### WP-03.06 — Failure ownership and skip reasons — **COMPLETE**

- **Delivered:** `triage.json` support in
  [`packages/script/src/baseline-report.ts`](../../../packages/script/src/baseline-report.ts) and the run's
  [`triage.json`](../baseline/2e70336124b1/triage.json). Evidence: [WP-03-06.md](../evidence/WP-03-06.md).
- **Attribution:** 93 of 93 failing cases owned across 14 defects (WP-02 30, WP-03 7, WP-11 29, WP-19 1,
  WP-20 19, WP-27 7) and 1,187 of 1,187 skipped cases explained by 37 source-backed conditions. A failure
  stays `FAILED` and stays in New failures; nothing is allowlisted.
- **Acceptance met:** 35 focused report tests pass, `bun run check` exit 0, totals unchanged from WP-03.04,
  re-reporting byte-identical, no triage warning, unmatched entries warned about rather than ignored.
- **Not done:** seven defects that no package owned created **WP-27**; clearing them is that package's work,
  not this one's, and no test was edited here.
- **Effort:** 0.25 d plus one stopped repeat run (WP-03-06 §6).

**Task dependency chain:** `03.01 → 03.02 → 03.03 → 03.04 → 03.05 → 03.06`. No task is parallelisable except
`03.02`'s discovery half, which `03.03` can consume as a fixture while classification is written.

---

## 6. Open decisions

| ID | Question | Recommendation | Owner |
| --- | --- | --- | --- |
| **D-WP03-1** | Can `--reporter=junit` be appended to the existing scripts, given `--only-failures` and composite scripts? | **RESOLVED 2026-10-28 by measurement.** Composite scripts must be expanded to leaves (done). `--only-failures` is display-only: junit recorded all 97 `@openbots/util` cases including passes, so no package script changes. Bun nests a per-describe `<testsuite>` inside the per-file one, so suite attributes double count (185 vs 97) — counts must come from `<testcase>` elements | closed |
| **D-WP03-2** | Does the baseline include Playwright suites? | Unit suite is required and authoritative; browser suites default to `NOT EXECUTED`. A browser run is a separate, explicitly authorised step because it needs a browser install and a display | implementation authorisation |
| **D-WP03-3** | Full run or `--affected`? | Full run. `--affected` needs a base SHA and hides packages, which is the defect being fixed | none — technical |
| **D-WP03-4** | Where do artifacts live and how long are they kept? | One directory per short SHA under `doc/fix/baseline/`, no `latest` symlink; keep the newest three by default, older ones deleted deliberately, never automatically | product/process |
| **D-WP03-5** | Allowlist format and who may add entries? | **IMPLEMENTED** as `<run dir>/known-failures.json` with `package`, `test`, `ownerWP`, `reason`, `addedAt`, optional `reviewBy`; a missing field is refused and an entry that matches no test is warned about. Additions still happen only during triage | WP owner + reviewer |
| **D-WP03-6** | Should the runner force an isolated `HOME` for every package, as `core` does? | **No in v1.** Only `core` already isolates; overriding `HOME` for other suites would change their behaviour and invalidate the baseline. Record the risk instead, and revisit if a suite is proven to pollute the developer profile. **Revisited by measurement (2026-10-28, WP-03.04):** `core` *does* set `HOME`, `USERPROFILE` and `openbots_TEST_HOME`, yet home-level ecosystem discovery still read the developer's `C:\Users\Vineeth\.claude` and six core cases failed because of local profile content ([WP-03-04.md](../evidence/WP-03-04.md) §4.3). Isolation therefore does not hold today; the leak is a code defect, not a runner-flag gap, so the decision stands and the defect is carried as an open issue | WP-03.05 owner assignment |
| **D-WP03-7** | How are failure owners and skip reasons recorded without hiding a failure? | **IMPLEMENTED 2026-11-06.** A `triage.json` in the run directory records `defect`/`owner`/`reason` per failing case and `reason`/`condition` per skipped file. Unlike `known-failures.json` it suppresses nothing: totals are unchanged, failures stay listed, and unmatched entries warn | WP-03 owner + reviewer | closed |


---

## 7. Audit inventory (files read, no execution)

| Read | Why |
| --- | --- |
| `package.json` (root) | Workspaces, `test` guard, `packageManager`, `typecheck`/`check` scripts |
| `bunfig.toml` (root), `packages/core/bunfig.toml` | `[test] root` guard, core preload (`openbots_DB=:memory:`) |
| `turbo.json` | `test` task (`outputs: []`), `transit`, uncached desktop test |
| `.github/workflows/check.yml`, `.github/workflows/test.yml` | What CI actually gates: lint + tsc in `check`, unit + e2e in `test` |
| `packages/*/package.json`, nested workspace manifests | The 31 `test` scripts and their flags |
| `packages/core/script/test.ts` | Custom runner: temp `HOME`/`XDG_*`, `:memory:` DB, secret scrubbing, arg forwarding, 30s timeout |
| `packages/core/test/lib/effect.ts` | Loopback-only `fetch` guard (network classification input) |
| `packages/core/test/preload.ts` | Database and npm-audit isolation |
| `bun test --help` (Bun 1.4.4) | `--reporter=junit` requires `--reporter-outfile`; `--only-failures` exists |
| File counts over `packages/**` and `services/**` | 1,136 unit files, 119 specs, 28 skip-bearing files, 60 platform-conditional files |

**No test was executed, no package was installed, no file outside `doc/fix/planning/` was written, and
nothing was staged, committed, stashed or switched.**

---

## 8. Risks and non-goals

| Risk | Mitigation |
| --- | --- |
| junit fidelity under `--only-failures` / composite scripts | Settle it by measurement on one small package (03.02) before the full run; fall back to console-summary parsing with the deviation recorded |
| A long run on Windows re-running 1,136 files | Sequential with per-target timeout and `--resume`; report the elapsed time honestly rather than trimming targets |
| Flakiness read as product defect | One run, no retries, durations recorded; a case that fails only in a repeat is flagged as flaky by a follow-up run, not silently retried |
| Environment attribution masking real defects | A failed probe is mandatory before any environment-dependent label |
| Artifacts leaking secrets | Secret-shaped variables stripped, logs capped, artifacts reviewed before commit |
| Suite state pollution across targets | Recorded per D-WP03-6; `core` isolates already, others are documented as developer-machine runs |
| The baseline becoming a gate by accident | It produces evidence only. CI behaviour is unchanged; making it blocking is a separate decision |
| Scope creep into fixing tests | Non-goal. WP-03.04 ends at triage with an owner, not a patch |

**Non-goals:** editing tests, scripts or `bunfig.toml`; installing browsers or dependencies; changing CI;
publishing a 4 GB or macOS claim; treating an allowlisted failure as passing.

---

## 9. Traceability

| Item | Status after this plan | Remaining work |
| --- | --- | --- |
| OB-003 — conflicting test-suite evidence | **Closed** — the baseline at `doc/fix/baseline/2e70336124b1/` records 25 pass / 7 fail targets and 14,190 pass / 93 fail / 1,187 skip cases; all 93 failures carry a defect, owner and reason, and all 1,187 skips carry a source-backed condition (`triage.json`); re-reporting is byte-identical ([WP-03-06.md](../evidence/WP-03-06.md)) | None for OB-003; the owning packages clear the defects |
| WP-01 typecheck gate | **COMPLETE**, re-verified | none |
| WP-08 / WP-09 / WP-10 prerequisites | Baseline needed so they do not chase known noise | WP-03.04 artifact |
| WP-02 R16 (memory) | Unrelated to this baseline; no overlap in artifacts | — |
| WP-05 / WP-16 hardware cells | Will be recorded `NOT EXECUTED` here, never `PASSED` | hardware |
