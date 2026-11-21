# OB-BUILD-VERIFY — Gate B status

Status: **BLOCKED for merge.** The nested-workspace, false-success, Python discovery and Windows runtime
allowlist defects are resolved and verified, and npm works inside the sandbox when driven the way the
launcher acceptance harness drives it — but npm still stalls through `build_verify`, five production
integration tests fail (three having regressed from fast failure to timeout), Maven is blocked on the
machine-wide JDK, the substituted-drive leak is unreproduced as a fix, and Desktop E2E has no configured
provider. Final acceptance review, technology matrix and the release decision are in
[`GATE-B-LOCAL-VERIFICATION.md`](./GATE-B-LOCAL-VERIFICATION.md).
Branch: `feature/OB-build-execution`. Pull request: #113 (open, not merged).

The later local report supersedes this file's regression matrix: it records the direct
`build_verify` integration suite (22 tests through the production registry), the fixed
unsupported-project status, the stale-evidence rule, and the nested-directory and Maven
sandbox blockers with fresh evidence.

This document records what was actually executed. It does not restate intent as
evidence: a check listed as blocked or not covered did not pass.

## Gate status

| Gate | Status | Where |
| --- | --- | --- |
| A — detection and planning | Complete | `packages/core/src/build.ts`, merged in #112 |
| B1 — detection foundations | Complete | `build.ts`, `build/collect.ts`, `build/executable.ts`, `build/quote.ts` |
| B2 — secure execution | Complete on the shell path | `build/execute.ts`, `build/run.ts`, `shell/authorize.ts` |
| B3 — agent integration | Complete | `tool/plugin/build.ts`, `skill/seed/build-test-verification`, agent skill lists |
| B4 — checklist and reporting | Complete | `schema/task-result.ts`, `session/projector.ts`, `session/task-context.ts`, `session/verification.ts` |

## Execution evidence (Windows, this host)

- `bun run check` — 34/34 tasks successful.
- `bun run typecheck` in `packages/core` — 0 errors across 2,107 files.
- `bun test` build/session/skill/agent suites — 265 pass, 0 fail.
- `bun test` build, fixtures, trigger, evidence and report suites — 97 pass, 0 fail.
- Live sandboxed runs: success, non-zero exit, timeout, no-tests, denied
  permission, missing toolchain, vanished working directory, interruption.
- Live project cycle: a real `bun test` failure, the fixture corrected, and the
  same verification passing on the rerun.

## Technology support

| Technology | Detection and planning | Executed here |
| --- | --- | --- |
| Bun, npm, pnpm, yarn | Verified | **Verified** (real build and test runs) |
| Maven | Verified | Blocked — see below |
| Gradle | Verified | Blocked — Gradle is not installed |
| Python | Verified | Blocked — see below |
| .NET | Verified | Blocked — .NET is not installed |
| Go | Verified | Blocked — Go is not installed |
| Rust | Verified | Blocked — Cargo is not installed |
| Flutter | Verified (tests only) | Blocked — Flutter is not installed |

A Maven 3.9.6 + Java 21 calculator fixture with JUnit 5 was confirmed outside
OpenBots (`BUILD SUCCESS`, `Tests run: 2`). Inside the sandbox it cannot run:

1. The Windows AppContainer reads only the workspace and the user profile, so a
   toolchain under `D:\app\apache-maven-3.9.6` or `C:\Python314` cannot be
   started; PowerShell reports "not recognized as the name of a cmdlet".
2. A relocated Maven distribution runs but cannot create a local repository in
   `~/.m2`, and the sandbox blocks network, so a cold repository cannot resolve
   plugin descriptors.

The product reports both outcomes as `blocked`/`failed` and never as passed.
Changing this needs a sandbox grant decision, which is outside this work package.

## Regression matrix

| ID | Scenario | Status | Coverage |
| --- | --- | --- | --- |
| BT-01 | Maven detection | Passed | `build.test.ts` |
| BT-02 | Gradle detection | Passed | `build.test.ts` |
| BT-03 | JavaScript/TypeScript detection | Passed | `build.test.ts` |
| BT-04 | Python detection | Passed | `build.test.ts` |
| BT-05 | Multiple build systems | Passed | `build.test.ts` (multi-project roots) |
| BT-06 | Missing build executable | Passed | `build-executable.test.ts`, `build-execute.test.ts` |
| BT-07 | Successful build | Passed | `build-run.test.ts`, `build-execute.test.ts` |
| BT-08 | Compilation failure | Passed | `build-run.test.ts`, `build-execute.test.ts` |
| BT-09 | Successful test execution | Passed | `build-fixtures.test.ts` (real `bun test`) |
| BT-10 | Failed test execution | Passed | `build-fixtures.test.ts`, `build-execute.test.ts` |
| BT-11 | Build timeout | Passed | `build-run.test.ts` |
| BT-12 | Execution cancellation | Passed | `build-run.test.ts` (interrupt) |
| BT-13 | Permission denied | Passed | `build-run.test.ts` |
| BT-14 | User approval required | Passed | `build-run.test.ts` (approval assertion) |
| BT-15 | Unauthorized external workspace | Passed (unchanged path) | existing shell authorization suites; `BuildRun` uses the same `ShellAuthorize.prepare` |
| BT-16 | Command injection protection | Passed | `build-quote.test.ts` |
| BT-17 | Paths with spaces | Passed | `tool-build-integration.test.ts` (real build and test) |
| BT-18 | Unicode workspace paths | Passed | `tool-build-integration.test.ts` (`my project ünïcode`) |
| BT-19 | Concurrent execution | Passed | `build-execute.test.ts` (two projects at once) |
| BT-20 | Automatic skill invocation | Passed | `tool-build-integration.test.ts` registers the plugin hooks and asserts the reminder |
| BT-21 | Multi-agent build verification | Partial | hook integration, two-session isolation and the `TaskResult` bridge pass; the full orchestration was not re-run |
| BT-22 | Checklist state updates | Partial | the evidence bridge and its statuses are tested; the To-Do surface is unchanged |
| BT-23 | Chat and project state isolation | Passed | `tool-build-integration.test.ts` (two sessions at once) |
| BT-24 | Restart persistence | Partial | covered by the existing `TaskStore`/`TaskHistory` suites, which have one pre-existing failure on this host |
| BT-25 | Failure correction and rerun | Passed | `build-fixtures.test.ts` (fail → correct → pass) |
| BT-26 | Unsupported project handling | Passed | `build-execute.test.ts` (nothing to build is not applicable) |
| BT-27 | Credential redaction | Passed | `secret-scrub.test.ts`, `build-execute.test.ts` |
| BT-28 | False completion prevention | Passed | `verification.test.ts` (`not_run` evidence never aggregates to a pass) |
| BT-29 | Documentation-only changes | Passed | `tool-build.test.ts` |
| BT-30 | Process and temporary cleanup | Passed | each live fixture removes its directory; the shell owns capture files |

## Platform status

- Windows: build, tests and sandboxed execution verified for Bun; Maven and
  Python execution blocked by sandbox grants as described above.
- macOS: not verified; no macOS host was available.
- Desktop (Electron) manual verification with the Java 17 Maven calculator
  prompt: not performed for this branch.

## CI and merge

GitHub Actions cannot run on this repository: every job reports "The job was not
started because recent account payments have failed or your spending limit needs
to be increased." The same condition affects `main`. The pull request therefore
stays open; it is not merged and no billing setting was changed.
