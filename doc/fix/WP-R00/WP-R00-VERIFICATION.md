# WP-R00 — verification record

Windows 11 x64 (build 26300) · Bun 1.4.4 · Node 26.3.0 reported by Bun, 24.14.1 on PATH · 12 CPUs · 15.7 GiB RAM
Branch `fix/OB-repository-baseline-reconciliation` · base `origin/main@22f00cec` · 2026-11-25

Every verdict below is the observed exit status of the command named, on this host, in this pass. Reruns and
overlapping selections are listed separately and are not added together.

---

## 1. Root verification — `bun run check`

| Item | Value |
|---|---|
| Command | `bun run check` (root) |
| Log | `.audit/wp-r00/check.log` |
| Result | **PASSED — exit 0**, `Tasks: 34 successful, 34 total`, `Cached: 0 cached, 34 total`, 1m12.8s |

`Cached: 0` matters: the previous audit's 34/34 was replayed from turbo cache and therefore proved nothing about
the current tree. This run executed lint, the namespace check and every package typecheck for real.

## 2. Environment doctor — `bun run doctor`

| Item | Value |
|---|---|
| Command | `bun run doctor` |
| Log | `.audit/wp-r00/doctor.log` |
| Result | **FAILED — exit 1**, 13 pass / 3 warn / 2 fail / 0 skip |

| Failing requirement | Detected | Consequence |
|---|---|---|
| PowerShell Core (`pwsh`) | not found on PATH | the PowerShell oracle skips itself and one desktop installer test fails |
| Ripgrep executable (`rg`) | not found on PATH | the managed binary is downloaded at runtime, so search suites cannot run cold or offline |

Warnings: Windows SDK absent, MSVC build tools absent, and 400 stale OpenBots temporary directories (oldest
`openbots-browser-client-65ac00be…`). Both failures are host tooling, not product defects; installing them needs
administrator tooling and is recorded as an owner action rather than performed here.

## 3. Complete local verification — `bun run verify:local --all --concurrency=1`

| Item | Value |
|---|---|
| Log | `.audit/wp-r00/verify-local.log` |
| Machine report | `.audit/verify-local.json`, `.audit/verify-local.md` |
| Outcome | **INCOMPLETE** — stopped during stage 10; see the stage table |

`--concurrency=1` was chosen because the host had 1.9 GiB free of 15.7 GiB.

| Stage | Verdict | Detail |
|---|---|---|
| 1 preflight (environment doctor) | FAILED | the same two host-tooling failures as §2 |
| 2 deps | PASSED | lockfile satisfied, 2 vendored archives verified |
| 3 lint (`bun run check`) | PASSED | |
| 3 lint-changed | **FAILED → FIXED** | 18 `anti-slop` findings in the recovered spec; after the rewrite `lint:changed` reports `0 problem(s) in 0 of 3 changed files` |
| 4 typecheck (`tsc`) | PASSED | the official compiler, which the repository treats as the source of truth |
| 5 unit tests (affected) | FAILED | `@openbots/desktop`: 365 pass / 2 unique failures — see §4 |
| 6 integration (session admission, task events, search) | PASSED | |
| 7 security suites | PASSED | |
| 7 isolation | PASSED | |
| 8 cli-build (compiled service smoke) | FAILED | `Compiled service did not discover the created plugin` — see §5 |
| 9 desktop build (`electron-vite build`) | **PASSED** | the production Electron bundle builds on Windows |
| 9 desktop splash | PASSED | |
| 9 desktop vendor | PASSED | |
| 10 e2e (app Playwright against the production build) | FAILED — run stopped | ~1,208 failed attempts across the 549-test suite; broad, unrelated specs failing on retry #2 |
| 11 packaged / 12 cleanup | NOT RUN | the run was stopped during stage 10 |

### 3.1 Why stage 10 was stopped

Stage 10 did not fail a handful of tests; it failed almost the whole suite, and the failure population included
specs untouched by anything in this package (`shell-panel-spacing`, `side-panels`, `tabs`, `timeline-geometry`,
`session-location-sync`, `settings-wsl`, `subagent-child-navigation`). Each failure is a real assertion failure with
a Playwright screenshot, so the browser did launch and the tests did execute.

Two conditions were present that a clean host would not have: 1.9 GiB free memory with `--concurrency=1`, and
20 residual Chromium/Electron processes left by the earlier stopped run. Neither is a product change. Continuing
the retry storm would have consumed the remaining budget without changing the verdict, so the run was stopped and
is reported as **INCOMPLETE**, not as a product regression.

**This is not evidence that the app E2E suite is healthy, and it is not evidence that it is broken.** It needs a
clean-host run with adequate memory before either claim is made.

## 4. Unit-test failures in detail

`@openbots/desktop` — 365 pass, 4 fail lines (2 unique), 3 unhandled errors, 43.0 s.

| Test | Verdict | Classification |
|---|---|---|
| `electron.vite.config.test.ts` → *minifies only builds…* | FAILED on `main`, **FIXED** | real stale assertion — see §4.1 |
| `installer grants sandbox access…` | FAILED | **environmental**: `Executable not found in $PATH: "pwsh"` |

### 4.1 The minify assertion contradicted a documented decision

`electron.vite.config.ts` sets `main.build.minify: false` deliberately: the CommonJS shim banner declares
`require`, and Rolldown's minifier renames one of the extension host's top-level module functions to `t`, which
collides with the renamed shim and yields a chunk Electron cannot parse. The test asserted `minify === (command ===
"build")` for main, preload **and** renderer, so it failed on a config that was working as designed.

Correction: main is now pinned to `false` in both modes, and preload/renderer keep the build-only expectation. This
is stricter for main than the previous assertion (it now holds in both modes) and weakens nothing.

Verified: `bun test electron.vite.config.test.ts` → **2 pass, 0 fail**.

## 5. Compiled service smoke

`packages/cli` `script/service-smoke.ts` failed with `Compiled service did not discover the created plugin` after
its retry loop (`service-smoke.ts:189`). The service itself started and logged normally; the plugin watcher did not
deliver the created file within the budget.

Observed once, concurrently with a root lint and a desktop test run. **Not attributed to a product defect and not
re-run in isolation before this record was written** — it is recorded as an open item (`D-WP-R00-12`) that needs a
clean-host repetition, not as a pass.

## 6. Production Electron smoke (scenarios A–L)

| Scenario | Status | Basis |
|---|---|---|
| A application startup | PARTIAL | desktop build passed; startup splash suite passed; no launch-and-observe run in this package |
| B project management | NOT RUN | requires the Electron harness run |
| C conversation | NOT RUN | |
| D multi-agent | NOT RUN | |
| E queue and cancellation | NOT RUN | |
| F browser | NOT RUN | |
| G screenshot | NOT RUN | |
| H build verification | NOT RUN | |
| I extension security | NOT RUN | |
| J knowledge and documents | NOT RUN | |
| K scheduler | **NOT TESTED — environment-blocked** | `packages/desktop/e2e/scheduler/` launched twice; the app itself failed to start; see §6.1 |
| L application shutdown | NOT RUN | |

### 6.1 Scheduler production E2E

The suite was recovered, wired to `test:e2e:scheduler`, and launched twice against the stage-9 production build.
Both attempts failed inside `beforeAll` while waiting for the window (`[data-slot="titlebar-v2"]`, 120 s), and the
application rendered its own startup-failure card:

> **Couldn't start OpenBots** — The editor could not finish starting. Retry to reload it.

with the underlying cause recorded beside it:

```
Error: EPERM, Permission denied: \\?\C:\Users\Vineeth\AppData\Local\Temp\openbots-settings-e2e-dTJm3e
```

The Electron main process had already logged `granted ALL APPLICATION PACKAGES read/execute` for its own `dist`
directory, then could not read the isolated E2E profile directory. The suite's own assertions never executed.

**Verdict: NOT TESTED, environment-blocked.** This is not evidence about the schedule logic. Two candidate causes
are left open and neither was fixed here: a Windows ACL/AppContainer grant missing on the temp profile root, and
interference from the 20 residual Chromium/Electron processes and 400 stale OpenBots temp directories the doctor
already reports. It needs a clean host with no residual processes before the suite is judged.

The suite compiles (`tsc` stage 4 passed) and lints clean (`lint:changed` 0 problems), so the recovery itself is
sound; what is missing is a host that can run it.

The earlier committed production evidence for the other suites (lifecycle 2/2, plan 10/10, queue 6/6,
file-activity 5/5, browser-app 4/4, settings 7/7) is recorded in `R11-FEATURE-INVENTORY.md` and was produced on
previous baselines. It is not re-measured here and is not claimed as this package's evidence.

## 7. Reconciliation-specific checks

| Check | Command | Result |
|---|---|---|
| Recovered spec compiles | `bun run check` stage 4 (`tsc`) | PASSED |
| Recovered spec meets lint policy | `bun run lint:changed origin/main` | **0 problems in 0 of 3 changed files** |
| Minify assertion corrected | `bun test electron.vite.config.test.ts` | 2 pass / 0 fail |
| Ancestry of the audited branch | `git merge-base --is-ancestor 0a4befa4 origin/main` | ancestor (0 ahead / 9 behind) |
| Unmerged commits on the abandoned stack | `git rev-list --count origin/main..<branch>` | 4 (only these) |
| Closure branches fully merged | same, 6 branches | 0 each |
| PR inventory | GitHub REST `/repos/b20vineeth/openBots/pulls?state=all` | 195 PRs, 194 merged, 1 closed unmerged |

## 8. CI (GitHub Actions)

Every job on `main@22f00cec` failed with an empty step list. Annotations for job `138987000355` (and every other
job checked) read:

> The job was not started because recent account payments have failed or your spending limit needs to be
> increased. Please check the 'Billing & plans' section in your settings

So CI is **BLOCKED by the account's billing state**, not by workflow configuration, source, tests or runners. No
repository change can fix it and none was attempted. Owner action: settle the payment or raise the spending limit
in GitHub Billing & plans, then re-run the failed jobs on `main`.

## 9. macOS

**NOT TESTED — BLOCKED.** No macOS host is available. Nothing in this package was executed on macOS and no macOS
result is inferred from Windows.

## 10. Counts, reconciled

| Source | Count | Note |
|---|---|---|
| root `check` turbo tasks | 34 | all executed, none cached |
| desktop unit suite (stage 5) | 369 tests / 67 files, 365 pass, 2 unique failures | run once |
| desktop `electron.vite.config.test.ts` (rerun) | 2 pass | focused rerun after the fix; not added to the total above |
| `lint:changed` (first run) | 18 problems | pre-fix measurement |
| `lint:changed` (after rewrite) | 0 problems | |

The previous audit's "720 passing tests" was a sum across many separately selected suites. This pass did not run
the same selection, so the two totals are not comparable and are not merged.
