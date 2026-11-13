# OpenBots Phase 1 — Verification Report and Release Readiness

Last updated: 2026-11-13 (second verification pass)
Host: Windows 10.0.26300 x64, Bun 1.4.4, 4 GiB-class dev machine, standard user
Repository: `D:/app/proj/openbots-dev`

## 1. Repository state analyzed

| Item | Value |
| --- | --- |
| Branch | `main` |
| Commit analyzed | `97a1ecbb5b0b60261c1854ad634b4c7641b9d053` (`feat(plugin): add install and management workflow`) |
| `HEAD` vs `origin/main` | `0 0` (identical after `git fetch origin --prune`) |
| Default branch | `main`; no `dev` branch exists on the remote |
| Work preserved | 11 modified + 4 new files, listed in §8; nothing reset, stashed, or discarded |
| Unmerged branch | `origin/fix/OB-macos-node-runtime-compatibility` (1 commit, `76c1fbef`) |
| API surface | Unchanged; no Protocol/`HttpApi` edits, so no client regeneration was required |

## 2. What this report covers

The previous pass established that every Phase 1 feature is implemented and merged. This pass
targeted the verification gaps and the repository tooling defect:

- integrated workflow evidence from durable state,
- Playwright/Electron end-to-end execution,
- Windows AppContainer acceptance,
- macOS comparison,
- `lint:changed` repair with regression tests,
- full regression sweeps including the security suite.

## 3. Changed files in this effort

| File | Purpose |
| --- | --- |
| `packages/core/src/mcp/client.ts` | Send the caller session ID in `_meta` as `ai.openbots/sessionID` |
| `packages/client/src/mcp.ts` | Read the same key when serving client MCP tools |
| `packages/client/test/mcp.test.ts`, `packages/tui/test/client-mcp.test.tsx`, `packages/server/test/client-mcp.test.ts` | Fixtures encode the OpenBots metadata key |
| `packages/core/test/mcp.test.ts` | Assert the allowlisted spawn environment (`extendEnv: false`, `ProcessEnvironment.forChild`) |
| `packages/core/test/plugin-planning-scheduler.test.ts` | Wait for an observable child session instead of sleeping 150 ms |
| `packages/core/test/multi-agent-plan.test.ts` | Explicit budgets for two long plan tests instead of Bun's 5 s default |
| `packages/core/test/task-store.test.ts` | **New coverage:** verification and investigation derived from durable rows |
| `packages/script/src/lint-base.ts` | **New:** testable base-ref resolution and scope reporting |
| `packages/script/test/lint-base.test.ts` | **New:** 13 regression tests for baseline selection |
| `packages/script/package.json` | Export `./lint-base` |
| `script/lint-changed.ts` | Thin CLI over the tested resolver; reports out-of-scope files |
| `docs/verification/PHASE-1-VERIFICATION-REPORT.md` | This report |

## 4. Integrated workflow verification

The chain is: prompt → task plan → agent/model selection → tool permission and execution → error
investigation → self-review → durable history.

Coverage before this pass was per-component (verification engine, investigation engine, scheduler,
store). The durable seam between them was untested: `TaskStore.verification` and
`TaskStore.investigations` derive their answer from persisted task rows plus evidence, and no test
read them.

Two tests were added to the keeper suite `packages/core/test/task-store.test.ts`:

1. **`derives verification from the evidence a plan recorded, not from a completion claim`** — three
   tasks with acceptance criteria are settled through the real transitions; only the verification
   task records a command and a Playwright result. Asserts the three criteria appear as
   requirements, `check-tests` and `check-build` are `passed`, coverage is `3/3`, and the decision
   is `verified`.
2. **`turns a durable failure into an investigation with one bounded correction`** — a failed task
   with a dependency error and recorded evidence. Asserts a `dependency` investigation bound to the
   failed task, a proposal naming the changed file, exactly one correction, a stable identity when
   re-read, and that self-review reports `failed` with `correctionTarget` = the failed task.

Both pass (`13 pass, 0 fail` in the file). They are deterministic: the model turn is scripted at the
provider seam, as the rest of the scheduler suites do.

**Not performed:** a live provider run of the full chain. No provider key is exported on this host
(`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY` all absent) and the
configured credentials live inside the app's encrypted store; spending the owner's credits was not
authorized for this pass. Live approved-model verification remains open.

## 5. Playwright / Electron end-to-end results

Command: `bunx playwright test e2e/regression/new-session.spec.ts --reporter=line --workers=1`
(`packages/app`).

Result: **14 failed, 0 passed** (14/14 executed, 125 s+ of retries excluded; local retries are 0).

Symptom, identical for every case: `[data-component="composer-editor"]` never appears
(`toBeEditable` → `element(s) not found`). The accessibility snapshot shows the shell rendered
(banner, main navigation, project sidebar with the fixture project "Summary") while the main pane
shows **"No project selected — Select or create a project from the sidebar to start chatting."**

A clean run on a separate port was used to rule out a stale server:
`PLAYWRIGHT_PORT=3100 bunx playwright test ... --grep "does not show session details"` → same
failure. A manually started Vite server on port 3000 predates this work, and Playwright reuses it
locally, but the fresh fixture-enabled server reproduces the result, so server reuse is not the
cause.

Assessment: the draft route renders the project-first empty state instead of the composer, so the
E2E fixture's draft project is not treated as selected. None of the changed files in this effort
touch app UI, routing, or project selection, so this is pre-existing and needs its own
investigation (fixture alignment with the project-first draft route, or a genuine draft-routing
regression). It is **not** fixed here, and no test was relaxed.

Consequence: none of the UI behaviours the brief lists (startup, project creation, composer, model
and agent selection, browser panes and popups, approvals, task checklist, chat navigation, quotes,
search, bookmarks, jump-to-latest, replay) has passing UI-level evidence in this environment.

## 6. Windows sandbox acceptance

Command (standard user, no elevation):
`powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-appcontainer-acceptance.ps1`
(`packages/core`).

Result: **PASS** (`SANDBOX_EXIT=0`), with operating-system evidence:

```
profile.create=OK createMs=17
profile.sid=S-1-15-2-2341773783-...-2555065817-2078690058
workspace.read=WORKSPACE_INPUT exit=0
workspace.write=WORKSPACE_OUTPUT exit=0
temp.read=TEMP_INPUT exit=0
temp.write=TEMP_OUTPUT exit=0
protected.read=Access is denied. exit=1
protected.escaped=False
root.escaped=False
parent.reads.protected=True
timing.profileCreateMs=17 startupMs=24 totalMs=65 jobProcesses=0
junction.read=Access is denied. exit=1
decision=PASS
profile.delete=OK
```

Covered: AppContainer profile creation, authorized workspace and temp access, denial of a protected
path outside the grant, no escape from the protected or root boundary, junction traversal denied,
no surviving job processes, and profile deletion on exit.

Not re-run: the elevated ancestor-access probe (its test is skipped on this host), and network
policy acceptance, which needs its own hardware/network matrix.

## 7. Security regression suite

Command: `bun run test:security -- --out .tmp-security-report` (5 suites, 20 targets).

Result: **FAIL — 436 cases, 306 pass, 47 fail, 83 skip, 125.7 s.**

| Suite | Status | Cases | Pass | Fail | Skip |
| --- | --- | --- | --- | --- | --- |
| isolation | fail | 15 | 13 | 2 | 0 |
| mcp | pass | 86 | 85 | 0 | 1 |
| permissions | pass | 139 | 139 | 0 | 0 |
| sandbox | fail | 171 | 44 | 45 | 82 |
| secrets-ipc | pass | 25 | 25 | 0 | 0 |

Root causes, from the failing cases:

1. **Shell execution fails closed with no confinement driver (majority of failures).** The refusal
   text is *"This project's sandbox policy owns shell execution and no verified confinement driver
   is available, so the command is refused rather than run unrestricted."* On this host the
   OpenBots shell path therefore refuses every command, so `shell-authorization` and `tool-shell`
   cases that expect real output fail. This is the intended fail-closed posture, not a widened
   sandbox; the suites need a provisioned, verified driver (built launcher plus policy) before they
   can pass here. It is also a functional blocker: with no driver on Windows, agents cannot run
   shell commands at all.
2. **External-approval scope is wider than the escaping directory.** `file-access-escape.test.ts:350`
   expects `C:/Users/Vineeth/AppData/Local/Temp/<run>/*` and receives `C:/Users/Vineeth/*`. The
   persisted grant is widened to the enclosing project root by `Project.root(fs, directory)` in
   `packages/core/src/file-access.ts`. Protected credential directories remain refused regardless,
   but a home-wide wildcard grant for a temp-directory escape needs an owner decision: intended
   durable-scope behavior, or an over-broad grant to be narrowed. Reported, not changed.
3. **Session listing scoping (2 cases).** `isolation.test.ts:115` and `:150` fail: a session does not
   keep its creation placement, and a listing returns a session the filter excludes. Project
   isolation is a release-critical contract, so these need triage before release.

No failure in this suite is attributable to the changes in §3; the touched code is MCP request
metadata, test fixtures, and a lint script.

## 8. macOS verification

Status: **BLOCKED (no macOS host available).** Nothing was claimed as verified.

Branch `origin/fix/OB-macos-node-runtime-compatibility` was compared without merging (475 insertions
across 7 files): a runtime gate (`packages/desktop/scripts/check-runtime.ts` + tests) enforcing Node
>= 22.12.0, a launcher `start-openbots-macos.command`, `docs/development/macos-startup.md`, a
`dev.ts` preflight, and package/`.gitattributes` tweaks. The document states the Node baseline comes
from Rolldown 1.2.5 (`node:util.styleText`), Vite 8 (`^20.19.0 || >=22.12.0`) and Electron 44.9.1.

Its unit test exists but was not executed from the branch (running it would require a worktree with
installed dependencies). macOS desktop startup, native module loading, managed browser, the
Swift VM sandbox helper, and shutdown/restart are all unverified and remain a release blocker per
the brief.

## 9. `lint:changed` repair

Original failure: the script resolved only `upstream/dev`, `origin/dev`, or `dev`, none of which
exist here, so it threw before linting anything.

Design now, implemented in `packages/script/src/lint-base.ts` (tested) with a thin CLI in
`script/lint-changed.ts`:

- explicit base wins (`argv` or `LINT_BASE`), and an unknown one errors instead of falling back;
- otherwise candidates are remote dev refs, then the remote's advertised default branch
  (`refs/remotes/origin/HEAD`), then a local `dev`, then main refs — dev compatibility first, while a
  stale local `dev` cannot outrank the real default;
- missing refs are skipped; when every candidate is missing the error lists all of them;
- committed and uncommitted edits are both included (`git diff <base>` against the working tree plus
  untracked files);
- files outside the anti-slop package scope are counted and printed, never silently dropped.

Evidence: `bun test test/lint-base.test.ts` → **13 pass, 0 fail**. Real run on this tree:
`lint:changed: no changed in-scope TypeScript files since 97a1ecbb5b; 12 changed file(s) outside the
anti-slop scope not linted` (exit 0), and `bun check --no-script -b` in `packages/script` → no type
errors (11 files).

## 10. Regression results

| Check | Command (cwd) | Result |
| --- | --- | --- |
| Core Phase 1 sweep | 48 feature files under `test/` (`packages/core`) | **540 cases, 538 pass, 0 fail, 2 skip** |
| Task store + new integration tests | `bun test test/task-store.test.ts` (`packages/core`) | 13 pass, 0 fail |
| Plan concurrency governor | `bun test test/multi-agent-plan.test.ts` (`packages/core`) | 5 pass, 0 fail |
| MCP suites | `mcp*.test.ts` incl. `mcp-attach` (`packages/core`) | pass (mcp suite 86 cases, 1 declared skip) |
| Core typecheck | `bun run typecheck` (`packages/core`) | No type errors, 2,074 files / 2 projects |
| Script typecheck | `bun check --no-script -b` (`packages/script`) | No type errors, 11 files |
| Client / server / TUI typecheck | `bun run typecheck` (each package) | No type errors (197 / 1,573 / 1,951 files) — measured earlier in this engagement; none of those files changed since |
| Changed-file lint | `bun run lint:changed` | exit 0 (see §9) |
| Security suite | `bun run test:security` | **FAIL** — 47 failures (§7) |
| App E2E (new session) | `bunx playwright test e2e/regression/new-session.spec.ts` (`packages/app`) | **FAIL** — 14/14 (§5) |
| Windows AppContainer acceptance | PowerShell acceptance script (`packages/core`) | **PASS** (§6) |

Skipped on this host and unchanged by this work: MCP descendant termination (Linux process-group
behavior) and the elevated AppContainer ancestor-access probe.

## 11. Remaining blockers

1. **Release-critical:** 47 security-suite failures — fail-closed shell with no provisioned
   confinement driver, home-wide external approval scope, and two session-isolation defects (§7).
2. **Release-critical:** app E2E is fully red; the draft route shows "No project selected" instead of
   the composer, so no UI behaviour has end-to-end evidence (§5).
3. **Release-critical:** macOS is unverified, and its compatibility branch is unmerged (§8).
4. **Open:** no live provider run of the integrated chain; only the deterministic scripted-provider
   seam is proven (§4).
5. **Open:** network sandbox policy acceptance and the elevated ancestor-access probe were not run.

## 12. Release recommendation

**Not ready for release review.**

The Phase 1 feature code is implemented, and the core feature surface plus the new integration
coverage is green on Windows (538/540 with two declared host skips). The Windows AppContainer
acceptance is genuinely verified at the OS level, and the repository tooling defect is fixed with
regression tests.

Three mandatory criteria are unmet: the security regression suite does not pass, no UI end-to-end
evidence exists, and macOS is unverified. Per the brief, Phase 1 must not be declared complete while
mandatory requirements are blocked, so the recommendation is to hold the release and close §11
before re-running this report.

## 13. Suggested order of work

1. Triage the two session-isolation failures, then the external-approval scope decision.
2. Provision a verified Windows confinement driver (or make the shell suites declare the missing
   driver as a skip with a recorded prerequisite) so the sandbox suite reports honestly.
3. Fix the draft-route/"No project selected" behaviour or the fixture that drives it, then run the
   app and desktop suites.
4. Run one live approved-model workflow with an injected failure.
5. Run macOS acceptance, including the unmerged runtime-gate branch.
