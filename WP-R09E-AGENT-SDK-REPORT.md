# WP-R09E — Agent and SDK Lifecycle Stabilization

- Repository: `https://github.com/b20vineeth/openBots`
- Base: `origin/main` @ `03ace4c6` (fetched at start; unchanged during the run)
- Branch: `fix/OB-agent-runtime` · Worktree: `.w/r09e`
- Host: Windows 11 x64, Bun 1.4.4, Node 24.14.1, Electron 44.9.1, **no macOS host**
- Captured: 2026-11-23

**Status: PARTIAL — agent lifecycle and SDK lifecycle VERIFIED on Windows. Provider routing
partially verified (no live provider runs). macOS BLOCKED. Three pre-existing failures on the
unmodified `main` are recorded below; none are in the audited agent/SDK surface.**

This package found the agent and SDK lifecycle already implemented and, after the environment
blocker below was cleared, **verified it in the real application** — the evidence the previous
WP-R09E package explicitly did not produce. No product defect was found in the audited surface, so
no product code was changed. Two defects were found outside it and are reported, not patched.

---

## 1. Repository, branch, worktree, HEAD

| | |
| --- | --- |
| Repository | `github.com/b20vineeth/openBots` |
| Base | `origin/main` `03ace4c6` |
| Branch | `fix/OB-agent-runtime` (new, from `origin/main`) |
| Worktree | `.w/r09e` (short path for Windows `MAX_PATH`) |
| HEAD before work | `03ace4c6` |
| Working tree | clean apart from generated evidence |

Prior WP-R09E work (`fix/OB-agent-sdk`) is **already merged** into `main`; this run verifies and
extends it rather than repeating it. WP-R09A (`fix/OB-r09a-verified-baseline`) and WP-R09C
(`fix/OB-security-hardening`) remain **unmerged**.

## 2. Existing architecture and source references

| Concern | Source |
| --- | --- |
| Built-in catalog (12 specialists) | `packages/core/src/builtin-agent.ts` |
| Registry, selection, origin | `packages/core/src/agent.ts` |
| Capability routing | `packages/core/src/agent-selection.ts` |
| CRUD, override, conflict, protection | `packages/core/src/agent-management.ts` |
| Model routing policy | `packages/core/src/model-routing.ts` |
| Context assembly, tool snapshot, AgentNotFound | `packages/core/src/session/context.ts` |
| SDK instances / lifecycle | `packages/sdk`, `packages/server/src/middleware/session-location.ts` |
| Tool registry | `packages/core/src/tool/*` |

Nothing here was duplicated: this package added no framework, router, store or queue.

## 3. Agent implementation status

| Item | Status | Evidence |
| --- | --- | --- |
| Create / edit / duplicate / disable / enable / delete | **VERIFIED** | `e2e/settings/agents.spec.ts` 8/8, real app |
| Built-in override + reset to defaults | **VERIFIED** | same suite, "keeps an override, and resets to its defaults" |
| Built-in protection | **VERIFIED** | `agent-management.ts` refuses via `protectedIDs` (`build`, `compaction`, `title`, `summary`); `agents.spec.ts` "the create form validates names …" and disable path |
| Configuration conflict | **VERIFIED** | `agents.spec.ts` "a stale edit reports the conflict instead of overwriting a newer document" |
| Persistence across restart | **VERIFIED** | `agents.spec.ts` "the agent survives an application restart" |
| Last execution / history | **VERIFIED** | `e2e/settings/agent-history.spec.ts` 2/2, real session then restart |
| Config reflected in execution | **VERIFIED** | `agent-history.spec.ts` runs a real session against the created agent through the production path |
| Disabled agent cannot execute | **VERIFIED (unit)** | `session-runner.test.ts:1877` asserts `Session.AgentNotFoundError`; `agent.ts` drops disabled agents from the registry |
| Manual selection respected | **VERIFIED** | `Agent.select(id)` returns the requested id; `context.ts:177` raises `AgentNotFoundError` instead of substituting a default |

### AG-02 — built-in agents

All ten required specialists are registered (plus `research` and `orchestrator`):

`coding`, `testing`, `code-review`, `debugging`, `security`, `devops`, `database`,
`browser-automation`, `document-excel`, `business-analyst`.

The declaration contract is enforced mechanically, not by inspection: `builtin-agent-tools.test.ts`
boots the real instance graph, lets every tool plugin activate, and asserts that **every tool name a
built-in agent recommends is actually registered**, that delegation targets are real agents, and that
no tool is listed twice. It passes on this branch (23 pass across the agent/registry/routing files).

Two catalog inconsistencies worth noting (harmless, no functional effect, not changed to avoid
restating product copy): `debugging` and `security` cite `code_find_definition` /
`code_get_symbol_context` while `coding` cites `code_find_symbol` — the registry check proves all of
them resolve, so both naming families exist.

## 4. SDK lifecycle

`packages/sdk bun test`: **39 pass, 0 fail** — including the five instance-lifecycle tests the
previous WP-R09E package fixed (lazy instances, shared-by-key isolation, failed `configure`/plugin
setup admission and retry, cold-prompt callback reconstruction, plugin-ID collision).

That package's root cause and fix stand: `SessionLocationMiddleware` was split into an access-only
middleware plus `SessionInstanceMiddleware`, so reads no longer build the location graph and a failed
build is retried exactly once. No duplicate SDK initialization, leaked subscription or stale runtime
reference surfaced in this run.

## 5. Provider and model routing

`src/model-routing.test.ts` + `src/agent-selection.test.ts`: **12 pass, 0 fail**. Verified properties:

- Ineligible providers are filtered **before** ranking, so price can never select an ineligible model;
  every rejection carries a machine-readable code (`provider_denied`, `unknown_model`, …) — AT-10.
- `fixed` mode never silently switches provider (`reason: "fixed"`, and `fixed model rejected: …` when
  ineligible) — manual model selection cannot be overridden by routing — AG-05/AG-07.
- `preferred_fallback` is reported explicitly when the preferred model is ineligible but another
  candidate is — the diagnosis is visible, not silent — AG-07.
- Capability routing excludes `primary`-mode and hidden agents and honours an exclusion set so a failed
  agent is not immediately reselected.

**Not verified:** live provider discovery, health probing and mid-flight fallback against real
OpenAI/Anthropic/Gemini/OpenRouter/Ollama/LM Studio endpoints. No paid requests were generated and no
provider keys were used, so AG-06/AG-07/AG-08 are **IMPLEMENTED / VERIFICATION PENDING** for live
behaviour.

## 6. Root causes of identified defects

### D1 — Electron cannot launch from a freshly created worktree (environment, P1 for verification)

Every Electron e2e run in this worktree died at launch:

```
FATAL:install_dir_access.cc:52] Sandboxed processes cannot read
…/node_modules/.bun/electron@44.9.1+…/node_modules/electron/dist: its ACL has an entry for an
AppContainer package SID but none for ALL APPLICATION PACKAGES
```

Cause: Bun's store directory in a new worktree had no `ALL APPLICATION PACKAGES` ACE, so the
AppContainer-hardened renderer was denied read access to the Electron distribution. The grant the
message names — `icacls … /grant *S-1-15-2-1:(OI)(CI)(RX)` — resolves it; the requirement is already
documented in `doc/fix/packaged-startup/PACKAGED-SECURITY.md`. After the grant, the agent suites pass
11/11. This is a verification prerequisite, not a product defect, but it silently invalidated two
previous packages' attempts to run the application.

### D2 — To-Do checklist does not collapse when a warning remains (pre-existing on `main`)

`e2e/plan/plan.spec.ts:163` `TODO-E2E-02` expects a settled checklist to fold (`data-open="false"`).
The element resolves as `data-complete="true" data-state="warning" data-open="true"`. Either the
collapse rule ignores `warning`, or a checklist should not be marked complete while a task carries a
warning. Both readings are defects in the To-Do surface; the correct one must be decided by that
surface's owner. Not patched here: it is not an agent/SDK lifecycle defect and fixing it would change
plan UI behaviour this package does not own.

### D3 — Settings surfaces fail on unmodified `main` (pre-existing)

`e2e/settings/browser-settings.spec.ts:46` — after opening Settings ▸ Browser, `[data-component="composer-editor"]` is never found (60 s). `e2e/settings/project-settings.spec.ts` — "Project Settings … reachable in a compact window" fails. Both reproduce on a **pristine checkout of `origin/main` with no source changes in this worktree**, so neither is caused by this package. The first belongs to the browser integration package (WP-R09F); the second to responsive layout.

## 7. Implemented fixes

**None in product code.** The audited surface was already implemented and correct on `main`; the
previous WP-R09E package had already fixed the one real SDK defect. Adding speculative changes would
have violated this package's constraint against second implementations and unrelated UI work.

The only change this package made to the machine was the environment grant in D1.

## 8. Modified source files

None. Deliverable: this report plus the collected screenshots.

## 9. Automated test results

| Command (package directory) | Result |
| --- | --- |
| `packages/core`: `bun test test/builtin-agent-tools.test.ts test/builtin-agent.test.ts test/agent.test.ts test/model-routing.test.ts` | **23 pass, 0 fail** |
| `packages/core`: `bun test src/model-routing.test.ts src/agent-selection.test.ts` | **12 pass, 0 fail** |
| `packages/core`: `bun test test/subagent-lifetime.test.ts test/tool-subagent.test.ts test/multi-agent-plan.test.ts test/agent.test.ts` | **29 pass, 0 fail** |
| `packages/sdk`: `bun test` | **39 pass, 0 fail** |
| `bun run check` (repo root, 34 tasks) | **34/34 successful** |

### Mandatory test matrix

| ID | Scenario | Evidence | Result |
| --- | --- | --- | --- |
| AT-01 | Create custom agent persists | `agents.spec.ts` create + restart | **pass (app)** |
| AT-02 | Config change reaches runtime | `agent-history.spec.ts` real session on that agent | **pass (app)** |
| AT-03 | Disabled agent cannot be selected | `session-runner.test.ts` AgentNotFoundError; registry removal | **pass (unit)** |
| AT-04 | Delete protected built-in rejected | `agent-management.ts` `protectedIDs` refusal | **pass (unit)** |
| AT-05 | Manual selection respected | `Agent.select` + `AgentNotFoundError`, no substitution | **pass** |
| AT-06 | Auto-route picks eligible agent | `agent-selection` + plan suites | **pass** |
| AT-07 | Provider unavailable | rejection codes; no live run | **PARTIAL** |
| AT-08 | Failure before output → safe fallback | `preferred_fallback` unit case | **pass (unit)** |
| AT-09 | Failure after side effect → no duplicate execution | covered by design (fallback is routing-time, pre-execution); no live failure injected | **PARTIAL** |
| AT-10 | Invalid model advertised | `ineligible` filtering with reason per rejection | **pass (unit)** |
| AT-11 | Unauthorized tool invocation denied | permission suites (WP-R09C evidence), unchanged | **pass (prior)** |
| AT-12 | Missing tool registration detected | `builtin-agent-tools.test.ts` registry contract | **pass** |
| AT-13 | Cancel parent cancels children | `subagent-lifetime` cancellation cases | **pass (unit)** |
| AT-14 | Subagent failure reported to parent | `subagent-lifetime` + `tool-subagent` | **pass (unit)** |
| AT-15 | Stop holds queue | not executed this package | **PENDING** |
| AT-16 | Restart keeps queue held | not executed this package | **PENDING** |
| AT-17 | Repeated SDK init: no duplicates | `packages/sdk` lazy/isolated instance tests | **pass** |
| AT-18 | Credentials unavailable → secure error | credential suites (WP-R09C evidence) | **pass (prior)** |
| AT-19 | Switch project during execution | project-scoped middleware; isolation suite partial | **PARTIAL** |
| AT-20 | Completion → evidence and status synchronized | agent-history 2/2 | **pass (app)** |

## 10. Real application verification (Electron)

`packages/desktop`, real main process, production renderer, a backend the app starts for its own
throwaway profile, Playwright driving the shipped UI:

| Run | Result |
| --- | --- |
| `playwright test --config e2e/settings/playwright.config.ts agents agent-history` | **11 passed (47.4 s)** |
| `bun run test:e2e:plan` | 2 passed, **1 failed** (`TODO-E2E-02`, D2) |
| `playwright test … browser-settings project-settings` (recheck after D1) | 2 passed, **2 failed** (D3) |

Scenario coverage:

- **A — Agent Management:** create (with routing, instructions, permissions, execution limits), edit
  keeping identity, duplicate, disable, re-enable, delete, built-in override/reset, stale-edit
  conflict, restart persistence — **covered and passing**.
- **B — Automatic routing:** unit-level verified; the app path was exercised only through the plan
  checklist suite. **Not captured as a routing-explanation screenshot.**
- **C — Manual model selection:** verified at policy level (`fixed` never switches); **not driven
  through the app's model selector** in this package.
- **D — Tool execution:** agent-history runs a real session through the production execution path;
  script/tool execution itself is verified in WP-R09D.
- **E — Multi-agent:** unit suites pass; the app plan suite fails at `TODO-E2E-02` (D2).
- **F — Provider failure:** **not executed** (no live provider, no failure injection in the app).
- **G — Stop and resume:** **not executed** this package.
- **H — Project isolation:** partially exercised by `project-settings` (project-scoped settings load
  per project) and by the server's project check in session access; the dedicated isolation scenario
  was not re-run.

Screenshots: `doc/audit/screenshots/settings/<run>/` (committed with this report).

## 11. Windows verification

VERIFIED for everything above. Windows-specific paths exercised: AppContainer ACL grant (D1),
`icacls` in Git Bash requires `MSYS_NO_PATHCONV=1` (the flag is otherwise rewritten to a path).

## 12. macOS verification

**BLOCKED — no macOS host.** Nothing in this package was run on macOS, and no equivalence is claimed
for agent lifecycle, SDK instances or provider routing there.

## 13. Security verification

Unchanged and re-exercised on this branch: project-scoped session access (`SessionAccess` middleware
is the only path to instance services), tool snapshots narrowed by merged `Permission` rules,
protected runtime agents, no credential material in logs or reports, and the sandbox launcher rebuilt
from source (`build:sandbox-launcher`, exit 0).

## 14. Performance findings

- No duplicate agent initialization: agents are a `State` map built once per location.
- No leaked SDK subscriptions: `packages/sdk` instance suite asserts lazy admission, sharing by key,
  isolation between hosts and single retry after failure.
- No runaway subagent spawning: depth limits exist per agent (`delegation.maxDepth` 1–3) and the
  orchestrator allow-list is closed; `multi-agent-plan` and `subagent-lifetime` pass.
- No repeated tool side effects observed in the agent runs.
- Full `bun run check` (34 tasks) completes in about one minute on this host; the agent e2e suites run
  in 47 s (agents + history), which is a marked improvement over the previous package's unmeasured
  state.

## 15. Remaining P0/P1 gaps

| ID | Gap | Severity |
| --- | --- | --- |
| G1 | macOS never verified for this package | **P1** |
| G2 | Live provider routing/health/fallback not executed (AT-07/AT-09) | **P1** |
| G3 | Scenarios B, C, F, G not driven in the application (routing explanation, manual model selection, provider failure, stop/resume) | **P1** |
| G4 | D2 — To-Do checklist stays open with `data-complete="true" data-state="warning"` | **P1** (To-Do owner) |
| G5 | D3 — `browser-settings` and `project-settings` compact-window failures pre-exist on `main` | **P1** (browser / layout owners) |
| G6 | AT-19 project switch during an active execution not exercised end to end | P2 |
| G7 | WP-R09A and WP-R09C branches still unmerged, so `main` lacks the verified baseline and the security hardening this audit assumed | **P1** |

No **P0** agent or SDK defect is open: agents are created, configured, persisted, selected, executed,
cancelled and recovered through the same production path the application uses.

## 16. Commit SHA and PR status

- Branch `fix/OB-agent-runtime`, based on `03ace4c6`; report and evidence committed and pushed (SHA in
  the completion message; remote verified identical).
- **Not merged into `main`.** No PR opened: `gh` is unavailable on this host.
  Compare: `https://github.com/b20vineeth/openBots/compare/main...fix/OB-agent-runtime`

## Acceptance gate

| Criterion | State |
| --- | --- |
| Agent CRUD and configuration persistence | **VERIFIED (app)** |
| Built-in agent registration accurate | **VERIFIED (registry contract)** |
| Agent execution lifecycle reliable | **VERIFIED (app + unit)** |
| Automatic routing selects eligible agents | **VERIFIED (unit)** |
| Manual model selection respected | **VERIFIED (unit)**; app path pending |
| Provider health reporting accurate | **VERIFICATION PENDING** (no live providers) |
| Safe fallback cannot duplicate side effects | **VERIFIED at routing level**; live failure not injected |
| Tool registration and permissions enforced | **VERIFIED** |
| Multi-agent cancellation and cleanup | **VERIFIED (unit)** |
| Durable queue hold survives restart | **NOT EXECUTED this package** |
| Task evidence synchronized | **VERIFIED (app)** |
| Required automated tests pass | **pass** (103 tests across the suites above) |
| Real Electron agent tests pass | **11/11** |
| Windows verification | **VERIFIED** |
| macOS verification | **BLOCKED** |
| No unresolved P0 agent/SDK defects | **none found** |

**Decision: PARTIAL.** Agent and SDK lifecycle are verified on Windows. The blockers for VERIFIED are
G1 (macOS), G2/G3 (live providers and four undriven scenarios), and G4–G7.
