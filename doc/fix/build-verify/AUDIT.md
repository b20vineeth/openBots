# OB-BUILD-VERIFY — Architecture audit (Phase 1)

Status: **audit only — no implementation started.** No runtime code was changed.

- Repository: `b20vineeth/openBots`
- Base: `origin/main` = `bf1c4bb847f73bb936d3cfcf320649d170c466ff` (verified 2026-11-20)
- Branch: `feature/OB-built-in-build-verification`
- Host: Windows. macOS behavior is **not verified**.

## 1. Existing capabilities (reuse, do not rebuild)

### Built-in skill registration already exists
- `packages/core/src/skill/seed.ts` — bundled `seeds` (release-notes, diagram, chart, architecture-diagram) plus
  `ensure({ root, discovered })`, which installs any seed the user lacks through `SkillImport.install` and skips an
  id that already exists, so a release never registers a duplicate or overwrites a user edit.
- Installed seeds are ordinary directories in the global skill root, so they appear in the existing Skills screen
  (`packages/app/src/settings/extensions/skill-manager.tsx`, `skill-dialog.tsx`, `project-skills.tsx`) and support
  edit, disable and uninstall through `packages/core/src/skill/managed.ts`.
- Availability is permission- and assignment-gated: `Skill.available` (`packages/core/src/skill.ts:33-34`) filters by
  the ruleset, guidance hides skills without a description or with `autoinvoke: false`
  (`packages/core/src/skill/instructions.ts`), and the `skill` tool re-checks the project assignment on load
  (`packages/core/src/tool/plugin/skill.ts:52-77`).
- Agents already declare skills: `packages/core/src/builtin-agent.ts` `skills` arrays at `:100` (coding),
  `:140` (testing), `:172` (code-review), `:208` (debugging). Registering availability for those four agents is one
  id per array.

### Execution, sandbox, permissions, cancellation
- `packages/core/src/tool/plugin/shell.ts` is the only execution path worth using: `:25` default 120s timeout,
  `:125` workspace-scoped cwd via `access.resolve`, `:141` `access.authorizeExternal`, `:146` `permission.assert`
  with the exact command and workdir, `:262` `jobs.start` with `recovery: { kind: "shell" }`. Results carry
  `exit`, `signal`, `truncated`, `timeout`; foreground and background runs, cancel on interrupt, and change-set
  accounting.
- `packages/core/src/shell.ts:26-34` wires `Shell.Service` to `SandboxGateway`, `SandboxExecution`, `SandboxLaunch`
  and `SandboxShell`, so execution is already sandboxed.
- `packages/core/src/change-set.ts` (used at `shell.ts:228-232`, `:268-273`) already refuses to re-run an identical
  failing command — a natural bound for repair retries.

### Verification model already exists
- `packages/schema/src/task-verification.ts:15-23` `Status = not_run | running | passed | failed | blocked |
  not_applicable`; `:26-33` `Decision = verified | partially_verified | failed | blocked | cancelled`;
  `:50-70` `Check` whose `method` is documented as "an acceptance criterion, a test suite, a build, security, a git
  step", with `expected`, `actual`, `status`, `evidence`, `mandatory`, `at`, `error`; `:98-104` `Coverage`;
  `:107-121` `Report`.
- The UI already consumes it: `packages/session-ui/src/timeline/todo-checklist.tsx` takes
  `verification?: VerificationReportView`, and `task-panel-model.ts:175-185`, `:316-318` reads checks by method.

### To-Do checklist and statuses
- `packages/core/src/tool/plugin/todo.ts` (`todowrite`, metadata `{ todos }`) with `TodoStatus` including `blocked`
  and `failed` (`packages/schema/src/task-plan.ts`).
- The same schema already reasons about verification work: `mutation()` returns `"build"` for `type: "verification"`
  or a `shell` capability, and `retryable()` only allows repeating read-only tasks.

## 2. Missing capabilities

1. **No stack detection.** `pom.xml|mvnw|gradlew|pyproject.toml|Cargo.toml|pubspec.yaml|dotnet build` appear only in a
   formatter (`packages/core/src/formatter/builtins.ts`), a file-icon map and a permission heuristic.
2. **No build/test orchestration:** no command selection, wrapper resolution, toolchain version check, test-count
   parsing, or "zero tests discovered" handling.
3. **No producer of build/test `Check` records** — the schema supports it, nothing writes it.
4. **No `build-test-verification` skill** and no agent lists it.
5. **No Build & Test Results UI**; the checklist shows only the existing verification badge.
6. **No failure classification** across tool missing, dependency missing, runtime mismatch, compilation, configuration,
   unit, integration, permission, sandbox, network and timeout.

## 3. Security implications

- Every build and test must run through `Shell.Service` so it inherits workspace-root resolution, external-directory
  authorization, per-command `permission.assert`, sandbox launch, timeouts, cancellation and change-set accounting.
  A second executor would bypass all of it and is out of scope.
- Detection must read only the authorized project root, using the existing `FileAccess`/`FSUtil` handling, with no
  home-directory or cross-project fallback.
- No global tool installation or executable download: Maven missing without `mvnw` is `blocked`, never auto-installed.
- Evidence and logs are scrubbed with `packages/core/src/secret-scrub.ts` before persistence.
- Interrupted or queued work must not auto-rerun, and removing a project must cancel its pending build/test jobs.

## 4. Minimal implementation plan (two review gates)

**Gate A — executable core**
1. `packages/core/src/build/detect.ts`: pure detection over the workspace file list — stacks, declared commands,
   wrapper presence. No execution.
2. `packages/core/src/build/run.ts`: build then test through the existing shell path, capturing command, cwd, exit,
   duration and output; classify failures; emit `TaskVerification.Check` entries (`method: "build" | "test"`) into the
   existing report. Bounded by one `Correction` per failure.
3. Skill seed `build-test-verification` in `SkillSeed.seeds` (SKILL.md only) plus the id in the coding, testing,
   code-review and debugging `skills` arrays.

**Gate B — UI and tests**
4. Compact Build & Test section beneath the checklist, fed by the same `Report` filtered by method, reusing
   `todo-checklist.css` tokens. File Activity stays where it is.
5. Unit tests for detection, classification and status mapping; app E2E for the section (compact, expanded, blocked,
   persistence after reload); server-level assertions that execution outside the workspace is refused.

## 5. Required regression tests

Maven with an installed toolchain; Maven through a valid wrapper; Maven missing without a wrapper (`blocked`); Gradle;
Node.js; Python; multi-module; compilation failure; test failure; no tests discovered (not success); permission
denial; sandbox refusal; timeout; user cancellation; retry after an authorized correction; reload persistence;
project switching; project removal during execution; unauthorized workspace access; Windows (macOS unverified).

## 6. Verification status of this document

Read-only inspection on Windows. Nothing was executed, no source file was edited, and no existing security test was
weakened or skipped. Implementation awaits explicit approval.
