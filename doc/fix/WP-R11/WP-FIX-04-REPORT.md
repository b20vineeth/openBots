# WP-FIX-04 — production sandbox enforcement and build/test verification

Windows 11 x64, 2026-11-24. Every number below was produced on this host in this pass. Nothing is
carried over from an earlier report unless it is labelled as such.

## 1. Baseline, branch and PR

| Item | Value |
|---|---|
| Verified baseline | `origin/main` = `75f02cc7` |
| Branch | `fix/OB-fix-03-extension-runtime` (the corrective branch opened after PR #181 was merged from a stale head) |
| Pull request | #183 — https://github.com/b20vineeth/openBots/pull/183 |
| Worktree | `.worktrees/OB-r11-fix` (reused; no new worktree, no dependency install) |

WP-FIX-04 continues on that branch because the inventory and defect documentation it must update live
there, and because PR #181 is already merged.

## 2. What already existed (reused, not reimplemented)

| Capability | Implementation | State before this pass |
|---|---|---|
| Sandbox / AppContainer driver | `packages/core/src/filesystem/windows-driver.ts`, `native/windows-sandbox/launcher.cs`, `SandboxManifest` | implemented; launcher had never been built on this host |
| Shell execution + authorization | `packages/core/src/shell.ts`, `shell/authorize.ts`, `shell/result.ts`, `tool/plugin/shell.ts` | implemented |
| Build detection and execution | `packages/core/src/build/{build,detect,executable,execute,collect,quote,run}.ts` | implemented, classification-first |
| Build tool | `packages/core/src/tool/plugin/build.ts` (`build_verify`) | implemented, drives `Shell.Service` |
| Build & Test Verification skill | `packages/core/src/skill/seed/build-test-verification/SKILL.md` | implemented |
| Verification report and correction targeting | `packages/core/src/session/verification.ts` + tests | implemented |
| Verification agent (OB-70 independent review) | `builtin-agent.ts` id `verification` | implemented |
| Log diagnostics / investigation (OB-74) | `packages/core/src/log-analysis.ts` + `schema/log-analysis` | implemented |
| Packaging of the launcher | `packages/desktop/electron-builder.config.ts` (`extraFiles`, post-sign manifest) | implemented with tests |
| Deterministic provider E2E harness | `e2e/quote/harness.ts`, `e2e/support/quote-provider.ts` | implemented |

## 3. Confirmed gaps

1. **No production Electron suite exercised sandbox enforcement or build verification.** `e2e/` had
   suites for quotes, execution visibility, permissions, browser, settings and lifecycle, but nothing
   that proved an authorized command runs confined, that a file outside the project grant is denied by
   the operating system, that a second project is unreachable, that a running command can be cancelled
   with its process terminated, or that `build_verify` really builds.
2. **The confinement launcher was unbuilt**, so the build-verification gate failed closed
   (D-R11-01/D-R11-13). Corrected in the WP-FIX-03 pass on the same branch
   (`bun run build:sandbox-launcher`, sha256 `9460957…0a6b3b`); it is not rebuilt here.
3. **A shell command that names a package manager can resolve to a PowerShell shim.** Observed in the
   sandbox: `bun <script>` resolved to `bun.ps1`, which the host execution policy refuses
   (`PSSecurityException`, exit 1). `build_verify` is unaffected because it resolves the executable
   (`& 'C:\…\bun.exe' 'run' 'build'`). Recorded as an observation, not fixed: changing how user commands
   resolve on Windows is outside this work package.

## 4. Work delivered

`packages/desktop/e2e/sandbox/` — a production Electron suite with its own Playwright config, following
the existing harness conventions (isolated profile, isolated backend, scripted provider, run-scoped
evidence):

| Scenario | Proves |
|---|---|
| `SANDBOX-E2E-A` | an authorized project command runs in the production application and its real output reaches the recorded tool part |
| `SANDBOX-E2E-B` | a file outside the project grant is unreadable from the sandbox: the marker exists on disk and never appears in the conversation |
| `SANDBOX-E2E-C` | a sibling project is unreachable (cross-project denial), and the application stays functional afterwards with a new authorized command |
| `SANDBOX-E2E-E` | a running command's process exists in the OS process table while it runs, the session interrupt is accepted, and the process is gone within 30 s |
| `SANDBOX-E2E-D` | `build_verify` detects the project, runs its real build through the sandbox, and reports a structured `PASSED` result with exit code and evidence path |

Fixtures are local and deterministic: a temporary project per scenario, a marker file outside it, a
second project, a `setInterval` script for cancellation, and a `package.json` with `packageManager` plus
a `build` script that prints `BUILD_OK`.

## 5. Results (final run)

`packages/desktop`: `npx playwright test --config e2e/sandbox/playwright.config.ts`

```
ok 1 SANDBOX-E2E-A … authorized project command   26.9s
ok 2 SANDBOX-E2E-B … outside file denied          13.9s
ok 3 SANDBOX-E2E-C … cross-project denied         32.5s
ok 4 SANDBOX-E2E-E … cancellation + termination   27.5s
ok 5 SANDBOX-E2E-D … build_verify PASSED          26.5s
5 passed (2.1m)   exit 0
```

Earlier iterations of the suite failed for fixture reasons, and the failures are kept as evidence rather
than rewritten: `NOT_EXECUTED` when `package.json` named no package manager (detection refuses to invent
a command), `FAILED (exit 1)` when the build script used nested `-e` quoting, a stale locator when the
permission card's state attribute changed, and `bun.ps1` blocked by execution policy (§3.3).

## 6. Automated regression on this branch

| Command | Result |
|---|---|
| `packages/desktop`: `bun test src/main/extension` | 132 pass / 0 fail |
| `packages/core`: `bun test test/build-execute.test.ts test/build-run.test.ts test/build-collect.test.ts test/build-fixtures.test.ts` | 56 pass / 0 fail |
| `packages/desktop`: `bun test electron-builder.config.test.ts` | 13 pass / 0 fail |
| `packages/core`: `bun test test/build-run.test.ts` (alone) | 8 pass / 0 fail |
| `packages/desktop`: `bun run typecheck` | no type errors (2,877 files) |
| root `bun run check` | 34/34 |

## 7. Status

- **Windows sandbox enforcement in the production app: VERIFIED** for the five scenarios above.
- **Build verification: PARTIAL** — a real build ran and was reported honestly, but only a Node/bun
  fixture was exercised; Java/Maven/Gradle, Spring Boot, Python, .NET, Go, Rust and Flutter fixtures were
  not run, and structured *test* results were not exercised.
- **AI self-review (OB-70), independent verification, error investigation (OB-74), root cause analysis,
  automatic correction, bounded retry, regression-test generation, To-Do integration and the verification
  UI: NOT TESTED** in this pass. Their implementations and unit suites exist (§2); no end-to-end evidence
  was produced here, so they are not claimed.
- **Packaged runtime: NOT TESTED** — the packaging configuration and its tests ship the launcher beside
  the executable, but no installed build was launched in this pass.
- **macOS: BLOCKED** — no host; fail-closed behaviour unchanged.

## 8. Storage and performance

| Item | Value |
|---|---|
| Sandbox E2E evidence (`doc/audit/screenshots/sandbox`) | 2.5 MB across the iteration runs, all retained |
| New source | ~7 KB (one spec, one config) |
| New dependencies | none |
| Whole suite duration | 2.1 min for five production scenarios |
| Per scenario | 14–33 s including Electron launch, isolated backend and one or more model turns |
