# OpenBots Development Status — Read-Only Audit

Audit date: 2026-11-25
Repository: `D:/app/proj/openbots-dev`
Branch: `fix/OB-knowledge-document-visualization-closure`
HEAD: `0a4befa416b0d594a8083e7affd955d243edfae6`
Working tree: no tracked modifications; only untracked audit artifacts (`doc/audit/...`, `.w/`, `.worktrees` evidence).
No fetch, pull, checkout, merge or branch change was performed.

> **Reconciled in WP-R00 (2026-11-25).** This audit ran on `0a4befa4`, which `origin/main` now has as an
> ancestor; current main is `22f00cec` (nine commits further, all WP-FIX-09F verification work plus docs).
> One finding below is superseded: **F20 / WP-FIX-09F is delivered on main** (`ca6db891` adds
> `session/correction.ts`, `session/review.ts`, their schema contracts and three suites), so its
> "autonomous correction not implemented" reading no longer holds. Every other row was re-checked against
> `22f00cec` in WP-R00 and stands. See `doc/fix/WP-R00/WP-R00-RECONCILIATION-REPORT.md`.

## Status vocabulary

- **Verified** — implemented and exercised by tests that were run in this audit (unit/integration). This is not an Electron end-to-end claim.
- **Implemented, unverified** — code and tests exist; the relevant suite or runtime path was not executed here.
- **Partial** — a material sub-requirement is missing or unreachable.
- **Broken** — a failure was reproduced. None was confirmed in product code.
- **Planned, not implemented** — absent from source, present only in docs/plans.

Completion estimates reflect checklist coverage of the audited source, not release readiness.

## Status table

| ID | Feature | Frontend | Backend | Integration | Tests | Overall status | Completion estimate |
|---|---|---|---|---|---|---|---|
| F01 | Built-in browser | Present: `packages/session-ui/src/components/embedded-browser.tsx`, `.../tools/tool-renderer.tsx` | Present: `packages/gui-extensions/src/browser/*` (29 modules: `chromium.ts`, `pane.ts`, `popup.ts`, `history.ts`, `auth.ts`, `policy.ts`, `network.ts`) | Desktop extension bundle; `plugin-browser` tools; e2e specs in `packages/desktop/e2e/browser` | `gui-extensions` browser suite: 86 pass | Implemented, unverified (E2E) | ~85% |
| F02 | Browser automation (Playwright) | Via `browser.*` tool cards; no dedicated UI | `packages/core/src/playwright/{manager,runner,driver,tests,runtime}.ts`, `core/src/tool/plugin/playwright.ts` (549 lines), 18 actions in `schema/src/playwright.ts` | Permission-gated tool plugin; artifacts in `.openbots/playwright`; Playwright resolved from the **target project's** install | 43 pass (4 files) | Implemented, unverified (E2E); dependency-conditional | ~80% |
| F03 | Popups / new tabs | Card/tab inventory in browser pane | `gui-extensions/src/browser/popup.ts`, `setWindowOpenHandler` in `chromium.ts`; SSO adopted-tab path | Managed popup shares opener session; no second `BrowserWindow` | `popup.spec.ts` etc. exist; not run | Implemented, unverified | ~75% |
| F04 | Screenshots | Tool cards; screenshot metadata in browser results | `core/src/tool/plugin/screenshot.ts`, `core/src/screenshot/compare.ts`, `desktop/src/main/extension/embeds.ts` (`capturePage`) | `DesktopBridge.capture`; artifacts in `.openbots/screenshots`; Playwright screenshot action | `screenshot-tool`, `screenshot-compare` pass | Partial (Electron capture path unexercised) | ~80% |
| F05 | Multi-agent system | `app/src/settings/agents/{agents,agent-dialog}.tsx` (create/edit/copy/duplicate/delete/enable/history) | `core/src/agent*.ts`, `delegation.ts`, `tool/plugin/subagent.ts` (depth policy, background jobs) | Parent/child sessions via `SubagentJob`; agent history API | `tool-subagent`, `subagent-lifetime`, `delegation` pass | Verified (unit/integration) | ~85% |
| F06 | Intelligent agent routing | Manual agent selection; auto via `subagent(agent:"auto")` | `agent-selection.ts` keyword/capability scoring; `model-routing.ts` policy, cost/health ranking, circuit breaker | Planner uses the same scorer (`session/planner.ts:742`) | `model-routing` tests exist; not run | Partial (heuristic; no routing history surface) | ~65% |
| F07 | Automatic model fallback | Not surfaced beyond execution events | `session/runner/fallback.ts`, `step.ts`, `llm.ts` (MAX_ATTEMPTS=3, `replayable` guards) | Re-routes excluding failed refs; fixed mode disables switching | `session-runner-fallback` pass | Verified (unit) | ~80% |
| F08 | Task planning and to-do | `session-ui/src/timeline/task-panel*`, todo card | `session/planner.ts`, `task-scheduler.ts`, `task-store.ts`, `tool/plugin/todo.ts` | Plan → tasks → verification; File Activity evidence | `task-scheduler*` (5 files), `plan-verification` pass | Verified (unit/integration) | ~85% |
| F09 | Pause / resume / cancel / revert | Queue panel, task controls, revert/undo UI | `session/revert.ts` (selective paths, undo conflict detection), `task-control.ts`, queue | Durable `session_revert_undo` table; protocol task actions | `session-revert` pass; queue/recovery E2E not run | Verified (unit); E2E unverified | ~85% |
| F10 | Chat history and navigation | `session-ui/src/timeline/conversation-nav.tsx` (search/outline/bookmarks/pins/checkpoints/summary), virtualizer, quote | `session/conversation.ts` annotations; per-session storage | Jump-to-message/latest; desktop E2E nav/quote specs | conversation-nav 15 pass; nav/quote E2E not run | Implemented, unverified (E2E); unread indicators uncertain | ~80% |
| F11 | Code analysis and graph | Code index UI/CLI output | `core/src/code-index.ts` (1,326 lines), `parser/extract/java.ts`, `code-index/{schema,resolve,sql}.ts` | SQLite symbol/import/reference tables; `findCallers`, `analyzeImpact`; incremental watcher | `code-index` pass | Partial (no Eclipse JDT, no semantic/GraphRAG) | ~60% |
| F12 | Security sandbox | Settings/environment surfaces | `core/src/sandbox/*` (policy, driver, registry, gateway, network), `filesystem/windows-driver.ts`, `filesystem/macos-vm.ts` | Capability policy, read-only mode, verified launcher hashes | 254 pass / 11 skip (sandbox+env+credential) | Implemented, unverified (runtime) | ~75% |
| F13 | Build, test, verification | Build verification cards, task report | `core/src/build/*`, `tool/plugin/build.ts`, `session/verification.ts` | Real exit codes; sandboxed shell; evidence records; no fake pass | 7 build test files + `tool-build*` pass; one flaky npm-timeout test | Verified (unit/integration) | ~85% |
| F14 | Plugin / extension framework | `settings/extensions/plugin-manager.tsx` | `packages/plugin` (65 files), `core/src/plugin/{host,supervisor,module,management,service}.ts`, `desktop/src/main/extension/*` | Install/preview/remove/enable/configure; isolated host; lifecycle tests | Desktop extension tests exist; not run | Implemented, unverified; **no per-plugin permission manifest** | ~75% |
| F15 | Discover marketplace | **Absent** (no marketplace TSX anywhere) | `core/src/marketplace/*` (official MCP registry, Smithery, Glama, custom), `plugin-marketplace/*` (npm, git) | **No protocol route and no product caller** of `createMarketplace` | `marketplace`, `plugin-marketplace` pass | Partial (unreachable backend) | ~40% |
| F16 | Workflow automation | Absent | Absent | Absent | None | Planned, not implemented | 0% |
| F17 | Background scheduler | `app/src/scheduler/*`, `/schedule` composer command | `core/src/schedule.ts` (728 lines: cron/interval/once, runs, retry, reconcile, missed-run cap), `server/src/schedule-ticker.ts` | Durable SQLite tables; sidecar `serve --service`; 10s tick | `schedule-*` pass; app scheduler model 15 pass | Partial (no OS notification while UI closed) | ~75% |
| F18 | Environment and secrets | Settings/environment UI | `environment-variables.ts` (1,279 lines: scopes, grants, audit table, resolve), `credential/*` envelope encryption + keystore + scrub | `OB-ENV` resolution, runtime injection, authorization | sandbox/env/credential 254 pass | Verified (unit/integration) | ~85% |
| F19 | Knowledge base and context | `app/src/knowledge/*`, `/knowledge` command, picker | `knowledge-base.ts` (notes/documents/chunks/reindex/search), `knowledge-text.ts` | Scoped by session project; `knowledge-base` tool; document indexing | `knowledge*` tests pass (9 files) | Verified (unit/integration); lexical search, not embeddings | ~80% |
| F20 | Self-healing investigation | Task panel remediation surface | `session/investigation.ts` (classify/hypotheses/signature), `task-store.ts` | Protocol investigate/remediate → server handler → scheduler retry | `investigation` pass | Verified (unit/integration) | ~80% |
| F21 | Skills management | `settings/extensions/skill-*`, project skills | `core/src/skill/{discovery,import,export,managed,instructions,seed}.ts` | Git index discovery, import/export, capability catalog | 19 skill-related files; capability-selection tests | Verified (unit); 4 of 7 planned skills | ~70% |
| F22 | MCP and UTCP | `settings/extensions/mcp-*` | `core/src/mcp/*` (stdio, socket, OAuth, instructions), `core/src/utcp/*` | MCP tools in registry; UTCP in capability catalog | MCP 26 files; UTCP 2 files pass | Verified (unit/integration) | ~85% |
| F23 | Windows and macOS | Electron windows, native menus | `process/runtime/windows.ts`, `filesystem/windows-driver.ts`, `filesystem/macos-vm.ts`, `start.cmd`, macOS launcher script | Platform branches + entitlements/installer config | Platform suites not executed (no app run) | Implemented, unverified (runtime) | ~65% |
| F24 | Packaging and auto-update | N/A | `electron-builder.config.ts` (nsis, hardened runtime, `notarize: true`, entitlements), `electron-updater`, `services/update` | Channels, rollout, minimum versions, signed-update check | `electron-builder.config.test.ts` exists; not run | Implemented, unverified (packaging not executed) | ~75% |

## Counts (24 features)

- Fully implemented and verified at unit/integration level: **9** — F05, F07, F08, F09, F13, F18, F19, F20, F22.
- Implemented, unverified end to end (E2E/runtime): **8** — F01, F02, F10, F12, F14, F21, F23, F24.
- Partial: **6** — F03, F04, F06, F11, F15, F17.
- Broken (confirmed): **0**.
- Planned, not implemented: **1** — F16.
- Blocked by external platform/credentials: **0 confirmed**; macOS and signed packaging are unverified, not blocked.

Note on F09: unit tests pass and the protocol/UI wiring is present, but queue and crash-recovery E2E suites were not run.

## Architecture baseline

- Bun 1.4.4 monorepo (`turbo`), TypeScript, Effect 4.
- Electron + SolidJS desktop (`packages/desktop`, `packages/app`), terminal UI (`packages/tui`), HTTP API (`packages/server`, `packages/protocol`), core runtime (`packages/core`), AI adapters (`packages/ai`).
- Local backend runs as a CLI sidecar: `openbots serve --service`, started by `desktop/src/main/service/background-service.ts`.
- Persistence: SQLite via Drizzle (`packages/core/src/database`).
- Tools are registered as internal plugins in `packages/core/src/tool/plugin/*` (24 modules).
- Extension host: `packages/gui-extensions` + `packages/plugin` + `packages/desktop/src/main/extension`.
