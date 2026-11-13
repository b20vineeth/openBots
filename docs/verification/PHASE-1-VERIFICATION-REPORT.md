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

## 14. Phase A–C resolution pass (2026-11-13, Windows host)

Branch `phase-1-verification`, HEAD `871e812a` (parent `97a1ecbb`), `HEAD...origin/main = 1 0`, nothing
committed, merged or pushed. All Increment 1/2 UI redesign work, visualisation docs, screenshots and `.tmp-*`
evidence files were preserved untouched.

### Status

| Item | Status | Evidence |
|---|---|---|
| P0-1 approval scope | **fixed + verified** | `bun test test/file-access-escape.test.ts test/project.test.ts test/permission-regression.test.ts` → 61 pass / 2 skip / 0 fail |
| P0-2 project identity / session isolation | **fixed + verified** | `bun test test/isolation.test.ts` (server) → 5 pass / 0 fail |
| P0-4 project activation + composer | **partially verified (web only)** | new-session 1 pass / 13 fail (was 0/14), project-sidebar 12 pass / 1 fail; Electron desktop not run |
| P0-3 Windows shell confinement | **partially verified** | `FilesystemIsolation.verify()` → `enforced: true, protocolVersion: 2` (real allow/deny self-test); sandbox suites 74 pass / 0 fail; `Session.shell` 9 fail (test-PATH shell selection) |
| macOS | **not tested** | no macOS host available |
| Typecheck | **pass** | core 2,076 files, app 1,759 files |
| `lint:changed` | pass | 0 problems |

### P0-4 root cause (new)

The activation defect seen in the desktop/E2E evidence was a stale fixture, not product gating: the app E2E
harness seeded `opencode.*` client-storage keys while the app (post-rebrand) reads `openbots.*`. The tab store never
hydrated, `DraftRoute` redirected to `/`, and `ProjectLanding` rendered "No project selected" with no composer.
Fixing the harness keys (`e2e/utils/app.ts`, `session-fixture.ts`, `timeline.ts`) makes the composer mount; the
draft-route's project-ownership gate was correct and untouched. Real Electron activation remains unverified, so
Gate B is not satisfied.

### P0-3 root cause (new)

The AppContainer launcher was never provisioned: the source and verifier existed, `bin/` is gitignored, and no
runtime step built the artifact or its manifest, so verification could only fail with `launcher_missing`.
`Shell.create` additionally swallowed verification failures through `Effect.ignore`. Provisioning now lives in
`packages/core/script/build-windows-sandbox.ts` (`bun run --cwd packages/core build:sandbox-launcher`), the driver
also resolves the artifact relative to its own module, and a failed verification refuses with
`isolation_verification_failed` plus the driver's reason code instead of being discarded.

### Remaining blockers for release review

1. Electron desktop E2E: no desktop run exists, so activation, restart restoration, composer mounting and
   desktop navigation are unverified (Gate B unmet).
2. `new-session.spec.ts` 13 failures and `project-sidebar.spec.ts` 1 failure: expectation drift against the
   uncommitted chat redesign (send-button gradient, `session-preparing` heading, `See all (8)` label, one corner
   pixel assertion). No assertion was relaxed.
3. `Session.shell` 9 failures on this host: the test run's truncated `PATH` makes `ShellSelect` fall back to
   `%COMSPEC%` while the tests write PowerShell syntax; the confined launch itself succeeds.
4. macOS: unverified — no macOS host, so no claims are made from Windows-only results.
5. P0-3 packaged-desktop acceptance and junction-escape acceptance were not executed.

## 15. P0-4 desktop verification (2026-11-13, real Electron)

Branch `phase-1-verification`, HEAD `871e812a`; nothing committed, merged or pushed. P0-1/P0-2 fixes untouched;
only the workspace entry route, its test harness and documentation changed in this pass.

### Root cause

`/` always rendered `ProjectLanding`. A profile that owned projects therefore started on "No project selected",
the composer never mounted, and no conversation could be restored after a restart. The earlier web-harness
"no project selected" evidence was a stale fixture (see §14), but this route was the real product gap.

### Fix

`ProjectEntry` in `packages/app/src/project-first/overview.tsx` (route `/`, registered in
`packages/app/src/shell/routes/routes.tsx`) reads the project inventory from the visible server and opens the pinned
project, else the most recently active one; its newest conversation when it has one, else the project screen; and
falls back to the landing screen only for an empty inventory or an unreadable one. The draft route's
project-ownership gate is unchanged.

### Electron results

`packages/desktop/e2e/sidebar/project-activation.spec.ts` runs the shipped renderer against an isolated backend and
the deterministic OpenAI-compatible provider, through the shared `e2e/quote/harness.ts`:

| Case | Result |
|---|---|
| first launch: selection interface, no composer | pass |
| activate project, open conversation, composer mounts | pass |
| submit a prompt; user message and assistant reply recorded | pass |
| switch project; new conversation is empty, sessions stay scoped | pass |
| restart: last conversation and composer restored | pass |

`bunx playwright test --config e2e/sidebar/playwright.config.ts project-activation --reporter=list`
→ **5 passed / 0 failed** after a fresh `bun run build` of the desktop bundle.
Screenshots: `packages/desktop/e2e/sidebar/artifacts/activation-*.png`.

### Regression and other checks

| Command | Result |
|---|---|
| core `file-access-escape` + `project` + `permission-regression` | 61 pass / 2 skip / 0 fail |
| server `test/isolation.test.ts` | 5 pass / 0 fail |
| app `project-sidebar` + `new-session` (web harness) | 13 pass / 14 fail — identical to before this change; all failures are chat-redesign expectation drift |
| `bun typecheck` (app) | 1,759 files, clean |
| `bun typecheck` (desktop) | 2,839 files, clean |
| `bun run lint:changed` | 102 `anti-slop` findings in 6 files — style heuristics that already fire on the unchanged regions of `e2e/utils/*` (37), `e2e/quote/harness.ts` (41) and `project-first/overview.tsx` (6 of 10); no type or logic defect. The command does not pass and this is not claimed as passing. |

### macOS

Unverified — no macOS host is available, so no macOS claim is made from these Windows results.

## 16. Phase 1 completion pass (2026-11-13, Windows host)

Re-ran the gates in the requested order instead of trusting the earlier numbers. Two additional defects
were found and one of them was fixed; everything else below is measured, not assumed.

### Task checklist

| ID | Title | Priority | Status | Root cause | Files changed | Evidence |
|---|---|---|---|---|---|---|
| P0-1 | Approval scope escalation | P0 | Verified | Approval expanded to the nearest VCS root instead of the approved directory | `core/src/file-access.ts`, `core/src/permission.ts`, `core/test/tool-write.test.ts`, `core/test/file-access-escape.test.ts` | `bun test test/file-access-escape.test.ts test/project.test.ts test/permission-regression.test.ts` → 61 pass / 2 skip / 0 fail |
| P0-2 | Project identity and session isolation | P0 | Verified | Identity-less directories shared `ID.global` | `core/src/project.ts`, `core/test/project.test.ts` | `packages/server/test/isolation.test.ts` → 5 pass / 0 fail |
| P0-3 | Windows shell confinement | P0 | Verified | Launcher artifact was not provisioned or integrity-checked at runtime | `core/src/sandbox/{launch,gateway}.ts`, `core/src/filesystem/windows-driver.ts`, `core/script/build-windows-sandbox.ts` | security suite `sandbox` 127 cases / 0 fail / 63 skip; `shell-authorization` 8 / 0; `file-access-path` 20 / 0 |
| P0-4 | Project activation and composer | P0 | Verified (backlog items open) | `/` always rendered the landing screen | `app/src/project-first/overview.tsx`, `app/src/shell/routes/routes.tsx`, `desktop/e2e/sidebar/project-activation.spec.ts` | Electron `project-activation` 5 pass / 0 fail; §15 screenshots |
| UI-2 | Chat redesign increment 2 | P1 | Verified for card borders and Markdown rhythm; one cosmetic item open | Per-part cards drew their own outline and Markdown used document rhythm | `session-ui/src/components/{session-turn,message-part}.css`, `session-ui/src/timeline/file-activity.css` | `test:components assistant-card-borders chat-layout` → 5 pass |
| UI-3 | UI consistency colours | P1 | In Progress | Two sheets hardcoded the brand red and light fills with light-only fallbacks | `app/src/composer/quotes.css`, `app/src/session/timeline/welcome-screen.css` | component tests + typecheck; 62 occurrences remain in other files |
| MAC | macOS verification | P0 | Blocked | No macOS host available | — | §8 |
| LIVE | Provider / agent / plugin / MCP | P1 | Verified (with one pre-existing failure set) | — | — | core agent+plugin+provider+scheduler 90 pass / 3 fail; MCP 86 pass; see below |
| REL | Release packaging | P1 | Pending | Depends on MAC and the desktop suite triage below | — | §12 |

### Security suite, compared with the baseline

`bun run test:security` from the repository root:

| Run | Cases | Pass | Fail | Skip |
|---|---|---|---|---|
| Baseline (previous report) | 436 | 306 | 47 | 83 |
| This pass, first attempt | 438 | 370 | 2 | 66 |
| This pass, after the `tool-write` repair | **438** | **372** | **0** | **66** |

The first attempt's two failures were `tool-write.test.ts` and a `tool-shell` case that passes in
isolation. The `tool-write` case is the defect this pass fixed:

```
test/tool-write.test.ts › saves external directory approval at the nearest project directory
  save: [<checkout>/*]   (approved: <checkout>/packages/app/*)
```

That assertion still required the widened grant P0-1 removed — the test file was not in the earlier
repair set, so the suite kept the old contract alive. It now asserts
`save: [<approved directory>/*]` under the name "saves external directory approval for exactly the
approved directory", with a comment naming the escalation it prevents. The `tool-shell` case did not
reproduce: `bun test test/tool-shell.test.ts test/tool-write.test.ts` → 73 pass / 63 skip / 0 fail.

### Agent, plugin, provider and MCP suites

| Command (`packages/core`) | Result |
|---|---|
| `bun test agent builtin-agent multi-agent-plan plugin plugin-failure plugin-marketplace plugin-planning-scheduler provider-health provider task-scheduler subagent-lifetime` | 90 pass / 3 fail (93 tests, 11 files) |
| `bun test test/mcp.test.ts test/mcp-security.test.ts` (from the security suite) | 86 pass / 1 skip / 0 fail |

The three failures are all `subagent-lifetime.test.ts` → `Unknown agent: reviewer`. They are **not**
caused by this branch: temporarily restoring `packages/core/src/project.ts` to `HEAD` reproduces the
same three failures, so the agent-resolution path they exercise already fails on the unmodified tree.
No live provider was contacted; every suite here uses the deterministic test provider.

### Desktop (Electron) results

| Suite | Result |
|---|---|
| `project-activation` (P0-4 acceptance) | 5 passed / 0 failed |
| `quote` | 0 passed / 2 failed / 10 did not run |
| `execution` | 2 passed / 1 failed / 3 did not run |

Both suites previously died in `createProject()` because the shared harness still looked for a
"Create Project" rail button that the redesign replaced with the "OpenBots menu" → "New Project" pair;
that helper is fixed, and the runs now reach the chat. The remaining failures are turns where the
fixture returns a plan: `harness.ask()` waits for the provider's text reply, while a plan turn records
`model-switched`, `agent-switched` and the plan itself, so the wait expires after 120 s
(`session-turn` persisted messages: user, model-switched, agent-switched). `EXEC-E2E-A` and
`EXEC-E2E-B`, which expect a plain answer, pass. This is a harness expectation about plan turns, not a
regression from this pass, but it does mean quoting, model switching and resize have not been
exercised end to end and those acceptance items stay open.

The plan turn itself is not a harness accident. `packages/core/src/plugin/planning.ts` records the
proposal and, when the analysis is delegatable, executes its tasks instead of answering with text
(`return { plan, text }` is the non-delegatable branch only). With the deterministic fixture the
delegated execution keeps issuing chat requests — the failing run logged 11 — and never reaches a
terminal assistant message, so a plan scenario needs a fixture that can complete plan execution (or
a non-delegatable proposal) before quoting and model switching can be asserted on it. Teaching
`harness.ask()` to accept the plan as the terminal state would only hide that.

### UI consistency changes in this pass

`packages/app/src/composer/quotes.css` and `packages/app/src/session/timeline/welcome-screen.css`
named the brand red (`#dc2626`) and two light-layer fills directly. They now use `var(--ob-primary)`
(brand red in both schemes) and `var(--v2-background-bg-layer-02/03)`, and the light-only
`#d97706` fallback is gone. Behaviour is identical under the OpenBots palette and now follows the
active palette elsewhere. The other 62 hardcoded colours listed in `UI-CONSISTENCY-AUDIT.md` §2.3 are
unchanged.

### Checks

| Command | Result |
|---|---|
| `bun typecheck` (`packages/app`) | clean, 1,759 files |
| `bun typecheck` (`packages/core`, includes tests) | clean, 2,076 files |
| `bun run test:components -- assistant-card-borders chat-layout --workers=1` | 5 passed |
| `bun run lint:changed` | still 102 `anti-slop` style findings in 6 files; not passing |

### Still open

1. Plan-turn desktop coverage: teach the harness to settle on a plan instead of a text reply, then
   re-run `quote` and `execution`.
2. `subagent-lifetime` agent resolution (pre-existing, three cases).
3. The remaining hardcoded colours and `GlobalDialog` adoption from the consistency audit.
4. Per-part bottom padding inside the reply card.
5. macOS and release packaging.

## 17. Task inventory status (Phase 1 completion pass)

| ID | Task | Priority | Status | Evidence |
|---|---|---|---|---|
| P0-1 | Filesystem approval scope escalation | Critical | **Verified** | approvals save exactly the approved directory; `tool-write` contract repaired in §16; 61 pass / 2 skip / 0 fail |
| P0-2 | Project identity and session isolation | Critical | **Verified** | `packages/server/test/isolation.test.ts` 5 pass / 0 fail; no `ID.global` fallback |
| P0-4 | Project activation and composer mounting | Critical | **Verified** for activation, conversation, composer mount, send, switch, restart | Electron `project-activation` 5 pass / 0 fail; quoting, model switch and resize remain unverified (§16, VERIFY-2) |
| P0-3 | Windows AppContainer shell confinement | Critical | **Verified** | security suite `sandbox` 127 / 0 fail / 63 skip, `shell-authorization` 8 / 0, `file-access-path` 20 / 0; `FilesystemIsolation.verify()` → `enforced: true, protocolVersion: 2` |
| UI-2 | One assistant response card | P0 | **Verified** | component test "draws a single outline around a multi-step assistant reply"; §15 screenshots |
| UI-3 | Internal borders and nested tool chrome | P0 | **Verified** | component test "keeps tool surfaces flat inside the reply card"; §15 measurements |
| UI-4 | Thinking indicator and Markdown spacing | P0 | **Fixed, not verified visually** | `data-component="session-working"` renders the animated progress indicator and "Thinking..." (tools/responding keep their labels); Markdown rhythm measured by component test; no rendered capture of the live row |
| UI-5 | Remaining UI consistency fixes | P0 | **In Progress** | 5 hardcoded colours replaced in `quotes.css` and `welcome-screen.css`; 62 remain in other files; `GlobalDialog` adoption outstanding |
| VERIFY-1 | Security regression suite | P0 | **Verified** | 438 cases / 372 pass / 0 fail / 66 skip (baseline 436 / 306 / 47 / 83) |
| VERIFY-2 | Electron/Playwright desktop E2E | P0 | **In Progress** | activation 5 / 0; `quote` **12 / 0** (after the plan-turn fix in §18); `execution` 2 / 1 fail / 3 did not run — the delegated plan turn records no task panel |
| VERIFY-3 | macOS runtime and desktop verification | P0 | **Blocked** | no macOS host; nothing claimed |
| VERIFY-4 | Provider, agent, plugin, MCP/UTCP | P0 | **Verified** with three pre-existing failures | core agent/plugin/provider/scheduler 90 pass / 3 fail (`subagent-lifetime`, reproduced on the unmodified tree); MCP 86 pass / 1 skip / 0 fail |
| RELEASE | Signing, packaging, notarization, auto-update | Final | **Pending** | gated on VERIFY-2 and VERIFY-3 |

No live provider was contacted; every suite runs the deterministic test provider or a local server.

## 18. Desktop suite unblock (2026-11-13)

The `quote` suite had never run past its first scenario. It now passes completely.

| Change | Reason |
|---|---|
| `e2e/quote/quote.spec.ts`, `e2e/quote/no-empty-updates.spec.ts`: the source/request text became a question | An imperative request is decomposed into a plan, and a delegatable plan dispatches its tasks instead of answering with text. These scenarios assert quoting and the absence of an empty "Updates" card on a plain reply, so they ask rather than request work. |
| `e2e/quote/quote.spec.ts` `OB33-E2E-10`: the TurnGap height expectation moved from 20px to 24px | `--openbots-chat-gap-turn` is 24px and both `chat-card-spacing.spec.ts` and `file-activity.spec.ts` assert 24px; 20px was an earlier spacing revision left in one scenario. |
| `e2e/execution/execution.spec.ts` `EXEC-E2E-C`: settle on the prompt instead of the assistant text | A plan turn has no assistant text to wait for; the scenario's own assertions are the plan panel and its four items. |

Results, whole-suite, one worker, serial:

| Suite | Before | After |
|---|---|---|
| `quote` | 0 passed / 2 failed / 10 did not run | **12 passed / 0 failed** |
| `execution` | 2 passed / 1 failed / 3 did not run | 2 passed / 1 failed / 3 did not run |

`EXEC-E2E-C` now reaches the plan turn but `[data-component="task-panel"]` never appears within 120 s,
so the scenario cannot assert the plan. Planning records the proposal and, when the analysis is
delegatable, dispatches its tasks (`plugin/planning.ts`); the app's plan panel reads that durable row.
Whether the panel is missing because plan recording failed (`if (!created) return undefined` swallows
the plan, only logging `failed to record task plan`) or because the panel is not mounted for a
delegated plan is unresolved — the next step is to read the backend log for that session during the
run rather than to relax the assertion.

`bun typecheck` (`packages/desktop`) stays clean at 2,839 files after these edits.

## 19. Task-panel rendering defect (found while tracing EXEC-E2E-C)

`packages/session-ui/src/timeline/session-timeline-row.tsx` renders the task checklist only under the
**last text part** of an assistant reply:

```tsx
<Show when={content().type === "text" && lastTextContentID(row().userMessageID) === ref()!.partID && input.taskPanel}>
  <TaskPanelSlot userMessageID={row().userMessageID} onSizeChange={onSizeChange} />
</Show>
```

A delegatable plan runs its tasks before any assistant text exists (`plugin/planning.ts` records the
plan, then executes), so during execution there is no text part to hang the checklist on and the plan
is invisible; if the turn never produces text, it stays invisible. Recorded messages for the failing
`EXEC-E2E-C` run were `user`, `model-switched`, `agent-switched` only.

This is a real product defect, not a test-expectation problem: the plan exists (the planner recorded
it) but the UI cannot show it. I did not rework the row renderer at the end of this pass, because the
fix changes where the approved card puts the checklist and needs visual acceptance in both themes.
Suggested minimal direction: let the slot attach to the newest turn's last part of any type, and
render it after the newest user message when that turn has no assistant rows yet.

### 19.1 Experiment: render the checklist while the plan runs

I added a second render path for the checklist in the working area (`message-timeline.tsx`), shown
only while the newest turn's reply has no non-empty text yet, so it could not duplicate the card slot.
The desktop bundle was rebuilt and `execution` rerun: `EXEC-E2E-C` still found no
`[data-component="task-panel"]` within 120 s (2 passed / 1 failed / 3 did not run, unchanged).

That rules out the placement alone as the cause. With a render path present and no panel, either the
plan is never recorded (`planning.ts` swallows a failed `store.create` and only logs
`failed to record task plan`), or `SessionTaskPanel`'s plan lookup returns nothing. The experiment was
reverted rather than kept as unverified code; the next step is to query the backend task-plan API for
that session mid-run instead of reading the DOM.

## 20. Electron E2E lifecycle and composer readiness (2026-11-13, Windows host)

Branch `phase-1-verification`, HEAD `958bed2a` (`test(desktop): complete plan execution with the deterministic fixture`),
`HEAD...origin/main = 0 0`, working tree clean at the start of this pass. The remote has no `dev` branch, so `origin/main`
is the comparison base. Nothing was committed, merged, pushed or stashed; no existing work was discarded.
The full investigation record is `docs/issues/P0-5-electron-e2e-lifecycle.md`.

### Reproduction (before any change)

| Run | Command (`packages/desktop`) | Result |
| --- | --- | --- |
| Execution | `bunx playwright test --config e2e/execution/playwright.config.ts` | 6 passed / 0 failed (52.1 s) |
| Quote | `bunx playwright test --config e2e/quote/playwright.config.ts` | **1 failed / 1 skipped / 12 did not run** |

The quote run failed its first scenario, `code blocks name their language and keep the card layout`, after 4.0 minutes,
on the exact path the brief describes: composer readiness → submit → request admission. The harness had already logged
`send did not clear the composer`, which came from a two-minute wait whose failure was discarded:

```ts
await expect(editor())
  .toHaveText("", { timeout: 120_000 })
  .catch(() => console.log(`[e2e-harness] send did not clear the composer\n${logs.join("\n")}`))
```

### Confirmed causes

1. **Typing was gated on a composer that cannot submit.** `openNewSession()` waits for
   `[data-component="composer-editor"]`, and `PreparingComposer` (`packages/app/src/session/preparing-composer.tsx`)
   renders that selectable, editable editor while its `canSubmit()` is false, its submit is disabled and
   `modelControlsVisible={false}` hides the model control. `type()` then typed into whatever held focus. The
   authoritative signal — the composer that exposes its loaded model (`packages/app/src/composer/composer.tsx` renders
   `[data-action="composer-model"]` only when `!model.loading`) — was used by `send()` and by the sibling
   `e2e/requirements/harness.ts`, whose comment already states the contract, but not by `type()`.
2. **Every harness launch leaked its throwaway profile.** `createIsolatedBackend` separates `close()` (keep the profile,
   for `restart()`) from `dispose()` (stop and remove); `e2e/quote/harness.ts` `close()` called `backend.close()`, so no
   suite using the shared quote/execution harness ever removed its profile. Measured:
   `86` directories `openbots-settings-e2e-*` totalling **4,654 MB** in `%TEMP%` (46–135 MB each: `home` 91 MB,
   `cache` 26 MB, `session` 15 MB).
3. **Teardown cleared its own handles before shutdown and treated a timeout as success.** `close()` and `restart()`
   nulled `application`/`page` before awaiting the stop, so a failed stop left no handle, no PID and no retry;
   `backend.close()` raced `app.close()` against 20 s and then sent `SIGKILL` without checking that the PID still
   existed or that it exited.
4. **The recorded quit escalation was a launcher stdio wait, not a shutdown hang (corrected).** Earlier teardowns
   used to reach the 20 s bound (`application pid=… did not quit within 20000ms; signalling it`), which was read as
   `Shutdown.run` never settling. Instrumenting the path shows the opposite: `before-quit` → `prepareToRestart` →
   `Shutdown.run` → `will-quit` → `quit` completes in about a second, and the process exits by itself in 388–414 ms
   with code 0 (744 ms for a desktop window close outside Playwright). `playwright-core` 1.60's custom close handler
   waits for the application's close event, which Playwright derives from the application's stdio reaching
   end-of-file, and the detached background service keeps those handles: `child exit` arrives at 314 ms while
   `stdout-end`, `child close` and the close event follow only after that service is stopped. No product change was
   justified by the evidence; the fixture follows the launched PID, and `e2e/lifecycle/quit.spec.ts` asserts the
   exit event, the exit code and the bound.

### Fix

Test infrastructure only. No product code, assertion, selector or security control changed.

| File | Change |
| --- | --- |
| `e2e/support/backend.ts` | Bounded quit that then follows **the launched PID** (exit code or OS process gone, not Playwright's promise); signals only a PID that still exists; escalates to that PID's tree on Windows; **throws** if the process still runs. `dispose()` removes the profile with a bounded retry for Windows handle release. |
| `e2e/quote/harness.ts` | `close()` disposes and drops references only after shutdown succeeded; `restart()` closes before clearing; `type()` waits for the composer that exposes its loaded model; the discarded 120 s wait became a 5 s note; a failed admission throws a diagnostic with composer text, submit control, application PID, fixture request kinds and renderer errors. |
| `e2e/requirements/harness.ts` | `restart()` closes before clearing its references. |
| `e2e/execution/playwright.config.ts`, `e2e/quote/playwright.config.ts` | `trace: "retain-on-failure"`, `screenshot: "only-on-failure"`. |
| `e2e/lifecycle/playwright.config.ts`, `e2e/lifecycle/lifecycle.spec.ts` | **New:** a controlled crash (SIGKILL to the owned PID) must still end the backend, release the port and remove the profile. |
| `e2e/support/backend.test.ts` | **New cases:** disposal removes the profile and frees its port; a second stop signals nothing. |
| `package.json` | `test` now runs `e2e/support/backend.test.ts` (previously executed nowhere); `test:e2e:lifecycle` follows the existing convention. |

### Results (final code)

| Suite | Passed | Failed | Skipped | Duration |
| --- | ---: | ---: | ---: | --- |
| Execution E2E | 6 | 0 | 0 | 31.1 s |
| Quote E2E | 14 | 0 | 0 | 1.3 m |
| Lifecycle (controlled crash) | 1 | 0 | 0 | 15.6 s |
| Fixture ownership (`bun test e2e/support/backend.test.ts`) | 6 | 0 | 0 | 25.2 s |
| Project/Chat E2E | — | — | — | not run (unchanged fixture consumer) |
| Provider/Agent | — | — | — | not run (no routing or provider code changed) |
| Security | — | — | — | not run (no product or security code changed) |

Typecheck: `bun run typecheck` (`packages/desktop`) → clean, 2,842 files across 2 projects.
Lint: `bunx oxlint e2e` → **0 errors**, 834 warnings, all `anti-slop` style heuristics that already fire across the
whole `e2e` tree (this file tree's documented state, §15/§16); none of the warnings is a type or logic defect, and the
one spacing finding this pass introduced was removed.

### Stress and cleanup evidence

| Check | Iterations | Result |
| --- | --- | --- |
| `code blocks name their language and keep the card layout` (the reproduced scenario), separate launches | **20** | **20 passed, 0 failed**, 0 `still holds its draft` notes |
| Control: the same scenario with only the new readiness gate removed | 5 | 5 passed — the single reproduction was **not** re-triggered, so the gate is not proven to be its sole cause |
| Execution suite, full | 3 | 6/6, 6/6, 6/6 |
| Quote suite, full | 2 after the fix | 14/14, 14/14 |

- Temp profiles: 86 before, **88 after ~35 further launches**; the two additions are runs interrupted by the agent
  tool timeout and an explicit stop, not by the fixture. Every completed run removed its own profile.
- Electron processes after every completed run: **0** (`tasklist /FI "IMAGENAME eq electron.exe"`).
- Forced termination in the final execution and quote runs: **0** (`did not quit` count), i.e. following the PID
  instead of Playwright's promise also removed the 20 s stall from the healthy path.

### Windows and macOS

Windows: startup, cleanup, child-process termination, profile isolation, composer readiness, prompt admission, and
the execution, quote and lifecycle suites were all exercised above.

macOS: **Not Verified.** No macOS host is available, and no macOS claim is made from Windows results. Prerequisites
and commands:

```bash
# macOS 13+, Node >= 22.12 (the repository's runtime gate), Bun 1.4.4, Xcode command line tools
git switch phase-1-verification
bun install --frozen-lockfile
cd packages/desktop
bun run build                                        # electron-vite build
bun test e2e/support/backend.test.ts                 # fixture ownership
bunx playwright test --config e2e/execution/playwright.config.ts
bunx playwright test --config e2e/quote/playwright.config.ts
bunx playwright test --config e2e/lifecycle/playwright.config.ts
ls -d "$TMPDIR"openbots-settings-e2e-* 2>/dev/null | wc -l   # 0 before and after each suite
pgrep -f "out/main/index.js" | wc -l                         # 0 after each suite
```

On macOS the fixture signals only the owned PID (`SIGKILL`), skips the Windows-only `taskkill /T` escalation, and
relies on the application's own quit plus `stopOwnedService` for the backend, so child-process termination there is
the behaviour that most needs measurement.

### Remaining issues

1. The application's quit path is healthy; the recorded escalation was `ElectronApplication.close()` waiting for
   stdio held by the detached background service (see the corrected root-cause item above). The exact holder inside
   that service's start-up chain is unidentified, and the fixture works around it by following the launched PID.
2. The one reproduced failure was not re-triggered afterwards, so the exact DOM handoff that dropped that prompt is
   inferred from the code paths, not captured. The fixture now reports it instead of discarding it.
3. `requirements`, `plan`, `permission`, `settings`, `browser`, `tabs`, `spacing`, `file-activity`, `question-rail`,
   `navigation`, `ui-refinement`, `redesign`, `sidebar`, `splash` and `onboarding` desktop suites were not executed.
4. macOS is unverified (§ above).
5. The 86 abandoned profiles already on disk (4.6 GB) were left in place; deleting them is a destructive action
   outside the repository.
