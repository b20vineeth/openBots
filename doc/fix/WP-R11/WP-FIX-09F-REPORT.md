# WP-FIX-09F — AI self-review, autonomous error investigation and bounded correction

Branch: `fix/OB-autonomous-verification-correction`
Base: `origin/main@152e3d2f` (PRs #187–#191 merged)
Date: 2026-11-25

This report separates what was implemented and executed from what was not. A capability is only
marked VERIFIED where a command in this document produced the result.

---

## 1. Repository baseline

- Base commit `152e3d2f` — `Merge pull request #191 from b20vineeth/fix/OB-scheduler-workflow-closure`.
- The prior corrective stack is present and intact on this base: WP-FIX-01/02 (`97d00a9b`), WP-FIX-03
  (`ee85b9d1`, `35e0938e`), WP-FIX-04 (`bda66972`, `77c58e09`), WP-FIX-05 (`e9a2ebef`, `a2024cca`),
  WP-FIX-09A (`482fb615`, `d3f153b9`), WP-FIX-09B (`b62b8340`, `bf0a72de`), WP-FIX-09C
  (`37ac7c0e`, `213fa92b`), WP-FIX-09D (`b838aa35`, `4bb68872`).
- `git log --grep='FIX-09' --all` reports no lost corrective commit; every reference above is reachable
  from `origin/main`.
- The checkout was on `fix/OB-token-optimization`, whose PR #187 was already merged. The new branch was
  created from `origin/main` so no work starts on `main` and nothing is stacked on a merged branch.
- Untracked pre-existing evidence directories (`doc/fix/security/*`, `doc/audit/screenshots/*`, `.w/`)
  were left untouched and are not part of any commit in this work package.

## 2. Existing implementations reused

No verification engine, correction engine, task scheduler or agent runtime was duplicated. The work
extends what already existed:

| Area | Module |
| --- | --- |
| Technology detection | `packages/core/src/build.ts` |
| Bounded workspace evidence | `packages/core/src/build/collect.ts` |
| Executable resolution | `packages/core/src/build/executable.ts` |
| Command planning, execution, classification | `packages/core/src/build/execute.ts`, `run.ts`, `quote.ts` |
| Authorized shell path | `Shell.Service` + `ShellAuthorize.prepare` (unchanged) |
| Verification report and decision | `packages/core/src/session/verification.ts` |
| Error investigation, classification, signature | `packages/core/src/session/investigation.ts` |
| Log analysis | `packages/core/src/log-analysis.ts` |
| Task lifecycle, attempts, retry | `packages/core/src/session/task-scheduler.ts` |
| Durable read models | `packages/core/src/session/task-store.ts`, `task-history.ts` |
| Checkpoints / File Activity / To-Do | `session/task-store.ts`, `session-ui/src/timeline/*` |
| `build_verify` tool | `packages/core/src/tool/plugin/build.ts` |

The investigation layer already produced a stable `signature`, a classification, evidence-backed
hypotheses and a proposal. It was reused as the fingerprint and root-cause source rather than
re-implemented.

## 3. Confirmed gaps

1. **No bounded correction loop.** `verification.ts` and `investigation.ts` both hard-coded *one*
   correction cycle in prose and in code (`"One automatic correction is allowed…"`). There was no
   attempt ledger, no attempt limit, no repeated-failure detection, and no stop vocabulary. A second
   failure therefore had no defined outcome, which is exactly the infinite-loop and false-completion
   risk the work package names.
2. **Independent review was declared but never produced.** `TaskVerification.Report.reviewer` existed
   and was never populated. There was no finding severity above `error|warning|info`, so
   "release-blocking review finding" could not be represented, and nothing could prevent a `verified`
   decision on review grounds.
3. **No completion gate.** Nothing connected a stopped correction loop or a review finding to the
   final decision, so `verified` was reachable while the loop had given up.
4. **Java targeting was unreachable.** `build.ts` planned only `mvn -B verify` / `gradle build`. There
   was no module or test-class targeting and no Spring Boot recognition.

## 4. Source changes

### 4.1 New schema contracts

- `packages/schema/src/correction.ts` — `Stage`, `StopReason`, `Limits`, `Attempt`, `State`,
  `Decision`, `Completion`.
- `packages/schema/src/review.ts` — `Severity` (`critical|high|medium|low|informational`), `Area`,
  `Finding`, `Decision`, `Report`, plus `blockers()` and `passed()`.

Both are additive; no existing schema was changed, so no generated client needed regeneration.

### 4.2 New Core behaviour

- `packages/core/src/session/correction.ts`
  - `fingerprint()` — redacts with `SecretScrub`, normalises hashes, line/column numbers and timings,
    then hashes with FNV-1a so a fingerprint is stable across processes and carries no credential.
  - `attempts()` — derives one attempt per durable attempt number, joining the investigation's own
    `signature` and `category` instead of re-classifying, and reading build/test outcome from the
    evidence types `build_verify` already writes.
  - `state()` — computes `stage`, `stop`, `resumeAt` and the reasons behind them.
  - `next()` — the single bounded decision a scheduler asks for.
  - `completion()` — the gate. `verified` requires `verified` verification, a resolved loop, no
    blocking review finding, and — when a correction actually ran — a review that ran at all.
  - Defaults: `maxAttempts: 3`, `maxIdenticalFailures: 2`.
- `packages/core/src/session/review.ts` — `assess()` derives graded findings from verification checks,
  the correction attempts and the changed-file scope. A finding is only written when a check, a file
  or an investigation backs it; nothing is inferred from prose.

### 4.3 Integration

- `session/verification.ts` — `Input` gained optional `correction` and `review`. The measured decision
  is still computed exactly as before; the gate may only reduce it, and the reasons it adds explain
  why.
- `session/task-store.ts` — `verification()` now derives measured report → investigation → attempts →
  review → correction state → gated report, all from the same durable rows. A restart therefore
  recomputes the same answer; no reviewer claim is stored.
- `build.ts` — `Targets` (`modules`, `tests`), Maven `-pl … -am` and `-Dtest` lifecycles, Gradle task
  paths and `--tests` filters, Spring Boot detection (`framework: "spring-boot"` with a note that
  `verify` runs the application-context tests). Target tokens are validated as plain module or test
  selectors; anything else is dropped and reported instead of being passed to the build.
- `build/execute.ts`, `build/run.ts`, `tool/plugin/build.ts` — thread `targets` through, and expose
  `modules` / `tests` on the `build_verify` tool so the Java targeting is reachable in production.

## 5. Verification executed

All commands were run on this Windows host from the paths shown.

| Command | Result |
| --- | --- |
| `cd packages/core && bun test test/correction.test.ts test/review.test.ts test/build-java.test.ts test/verification.test.ts test/verification-correction.test.ts test/build.test.ts test/build-execute.test.ts test/investigation.test.ts test/task-history.test.ts` | **155 pass, 0 fail** (397 assertions) |
| `cd packages/core && bun test test/task-store.test.ts test/task-plan.test.ts` | **13 pass, 0 fail** |
| `cd packages/schema && bun typecheck` | 0 type errors (175 files) |
| `cd packages/core && bun typecheck` | 0 type errors (2,180 files, 2 projects) |
| `bun run check` (repository root) | **34/34 tasks successful, exit 0** — oxlint, ast-grep, namespace check and every package's typecheck |
| `bunx oxlint <13 changed files>` | 0 warnings, 0 errors |
| `bun script/check-namespace.ts` | ok (1,333 files) |
| `bun run verify:local` | see §6 |

### 5.1 What the new tests actually assert

`packages/core/test/correction.test.ts`
- a fingerprint is stable across line numbers, column numbers and timings, differs between a build and
  a test failure of the same text, and is identical for two different credentials (so it carries none);
- attempts are derived per attempt number with the real build/test outcome; a `not_run` check never
  becomes a pass; the investigation's signature and category are reused;
- the loop stops on `attempts_exhausted`, on `repeated_failure`, on `cancelled`, on
  `authorization_revoked`, on `approval_required`, on `unsafe_operation` (a denied operation) and on
  `root_cause_unknown`, while distinct failures keep correcting;
- the gate refuses `verified` for a blocking review finding, for a stopped loop and for a correction
  with no review, and passes when the review is clean and the loop resolved;
- `VerificationReport.report()` downgrades a genuinely `verified` plan to `failed` when a critical
  review finding is supplied and to `blocked` when a stopped correction loop is supplied.

`packages/core/test/review.test.ts`
- a failed security check is `critical`, a failed or unrun requirement is `high`, a correction without
  a regression test is `medium`, an out-of-scope change is `medium` with its file as location, a
  blocked verification is `blocked`, and the renderer never emits a raw credential.

`packages/core/test/build-java.test.ts`
- `mvn -B verify` with `coversTests: true`; wrapper preference; Spring Boot detection; `-pl … -am`
  module targeting; `compile -DskipTests` + `-Dtest=…` for a targeted test class; refusal of a token
  that could be read as an argument; the Windows `mvnw.cmd` form; Gradle `:app:build`, `--tests` and
  the untargeted `build`.

## 6. What is **not** verified

Stated plainly so nothing below is mistaken for a pass:

- **`bun run verify:local` did not complete, and would fail on this host independently of this
  branch.** Its stage 1 environment doctor exits 1 on two pre-existing host gaps:
  `PowerShell Core (pwsh) — not found` and `Ripgrep executable — not found` (13 pass, 3 warn, 2 fail).
  Stage 2 (dependency install + vendored archives) PASSED. Stage 3 (`bun run check`) began and the run
  was interrupted before it reported; `bun run check` was run separately to completion and passed
  (§5). No verify:local stage result is claimed as a pass.
- **Production Electron scenarios A–N (§40) were not executed.** No production Electron build was
  run, so no scenario result exists. Automatic correction was exercised at the engine and store level
  (real durable rows, real evidence, real retry and verification code), not through a live provider in
  the packaged application.
- **No live AI-provider run.** No paid provider usage was consumed.
- **macOS: BLOCKED.** No macOS host was available. Windows results are not evidence for macOS.
- **`bun run verify:local` and `bun run check` were run on Windows only.**
- **No pull request.** `gh` is not installed on this host (`gh: command not found`) and no GitHub token
  is configured, so no PR could be created or verified. The branch and its commits are local; the push
  attempt and its result are recorded in §8.
- **Java and Spring Boot verification against a real JDK/Maven project was not run.** Detection,
  targeting and Spring Boot recognition are covered by unit tests over fixture workspaces; no JDK
  fixture project was built. Feature 36 in the inventory therefore stays PARTIAL.

## 7. Acceptance matrix (as executed)

| Item | Status | Evidence |
| --- | --- | --- |
| Automatic verification planning | VERIFIED (unit) | `build-java.test.ts`, `build.test.ts` |
| Java compilation / test planning | VERIFIED (unit) | `build-java.test.ts` |
| Spring Boot detection | VERIFIED (detection only) | `build-java.test.ts` |
| Structured build results | VERIFIED (existing + reused) | `build-execute.test.ts` |
| Structured test results | PARTIAL | existing empty-suite rule only; no JUnit XML aggregation |
| Error investigation | VERIFIED (unit) | `investigation.test.ts` |
| Error classification | VERIFIED (unit) | `investigation.test.ts` |
| Root cause analysis | VERIFIED as hypothesis-labelled (unit) | `investigation.ts` hypotheses |
| Automatic correction | VERIFIED (engine + store) | `correction.test.ts`, `task-store.test.ts` |
| Bounded retry | VERIFIED (unit) | `correction.test.ts` stop cases |
| Failure fingerprinting | VERIFIED (unit) | `correction.test.ts` |
| Independent review | VERIFIED (engine) | `review.test.ts` |
| False completion prevention | VERIFIED (unit) | `correction.test.ts` gating cases |
| Checkpoint / File Activity / To-Do integration | NOT TESTED in this pass | unchanged modules; correction state is not yet surfaced in the panels |
| Cancellation / queue hold | NOT TESTED in this pass | owned by WP-FIX-05 |
| Project authorization / security regression | NOT TESTED in this pass | owned by WP-FIX-03/04 |
| Production Electron E2E | NOT TESTED | no production build run |
| Windows | PARTIAL | unit, typecheck and lint only |
| macOS | BLOCKED | no host |
| Root verification (`bun run check`) | VERIFIED | exit 0, 34/34 tasks |
| Git commits | see §8 | |
| Remote push | see §8 | |
| PR creation | BLOCKED | `gh` unavailable |

## 8. Git delivery

Recorded at delivery time in the final assistant message; commit SHAs and push status are stated there
and are not duplicated here so this file cannot drift from the repository.

## 9. Remaining work (recommended next package)

1. Surface `Correction.State` and `Review.Report` in the To-Do checklist and File Activity panels so
   §27/§25 are user-visible rather than API-only.
2. Drive the loop from the scheduler: call `CorrectionReport.next()` at a failed-task boundary and
   bind the approved correction to the retry attempt, so the bounded loop is automatic end to end.
3. Aggregate JUnit/Surefire/Failsafe XML into structured test counts.
4. Run production Electron scenarios A–N, including a real Maven/Spring Boot fixture project.
5. Run the same verification on macOS.
