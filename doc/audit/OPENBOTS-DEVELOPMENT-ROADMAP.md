# OpenBots Development Roadmap (Evidence-Based)

Audit date: 2026-11-25 · HEAD `0a4befa4` · read-only audit

> **Reconciled in WP-R00.** The order below is superseded by the WP-R00 sequence: WP-R00 (reconciliation) →
> WP-R08A → WP-R08B → WP-R09A/B/C → WP-R10A/B/C → WP-R11 → WP-13. See
> `doc/fix/WP-R00/WP-R00-RECONCILIATION-REPORT.md` §10.

The existing execution roadmap order is respected: **WP-R07 → WP-R08 → WP-R10 → WP-R11 → WP-13**.
R07/R08 are treated as delivered except where this audit found a concrete gap (extension permission boundary).
Work starts on a `feature/*` or `fix/*` branch from `origin/main`; never on `main`.

## Sequence

### WP-R08A — Extension permission boundary (hardening of WP-R08)
- **Feature:** F14 (extension framework), prerequisite for F15
- **Priority:** P0
- **Required development:** declared permission manifest for plugins/extensions; host enforcement at tool/network/filesystem/credential boundaries; install-time review; failure isolation preserved.
- **Acceptance criteria:** a plugin without a declared capability cannot read workspace files, open sockets, or resolve credentials; install UI shows the declared set; existing `packages/plugin` API consumers still load.
- **Verification:** new host-boundary tests; `packages/core` plugin tests; `packages/plugin` tests; `bun run check`; desktop extension lifecycle tests.
- **Dependencies:** none (uses existing `desktop/src/main/extension/policy.ts` and `core/src/plugin/host.ts`).

### WP-R08B — Discover marketplace integration
- **Feature:** F15
- **Priority:** P0 (after R08A)
- **Required development:** protocol group + server handler for search/detail/preview; client regeneration (`bun run generate` in `packages/client`); Discover UI; install → permission review → install → update → uninstall; source health/failure display.
- **Acceptance criteria:** official MCP registry and one plugin source are searchable from the UI; preview shows permissions and compatibility; install is refused without review; uninstall removes the plugin/skill/MCP entry; source failure degrades without breaking the page.
- **Verification:** protocol handler tests; app component tests; permission-gate tests; live fetch marked separately if credentials/network are used.
- **Dependencies:** WP-R08A; regenerated client.

### WP-R11A — Browser and screenshot end-to-end re-verification
- **Feature:** F01, F02, F03, F04
- **Priority:** P1
- **Required development:** no new feature work expected; fix only what the suites expose.
- **Acceptance criteria:** `test:e2e:browser`, `browser-app`, `popup`, `zoom`, `metrics`, `packaged` pass on Windows; popup → auth → parent session retains cookies/partition; `screenshot.capture` produces a viewable artifact and metadata.
- **Verification:** the named Electron Playwright suites plus the existing 86 browser unit tests.
- **Dependencies:** desktop build; display harness.

### WP-R11B — Background notification delivery
- **Feature:** F17
- **Priority:** P1
- **Required development:** main-process notification service fed by scheduler run events; tray/OS notification for due/failed runs while the window is closed; redaction of prompt text; click-to-open session.
- **Acceptance criteria:** a schedule fires with the window closed and raises one OS notification; failure runs are distinguishable; no secret/prompt leakage in notification text; in-app coordinator unchanged.
- **Verification:** unit tests for the notifier and redaction; an Electron lifecycle test that closes the window, waits for a schedule, and asserts the notification call.
- **Dependencies:** scheduler run events (present).

### WP-R11C — Playwright dependency strategy
- **Feature:** F02
- **Priority:** P1
- **Required development:** decide bundled vs project-local runtime; add probe + remediation message; ensure `playwright.launch` reports a blocked dependency rather than a generic failure.
- **Acceptance criteria:** a project without Playwright gets an actionable, non-retryable error; a project with Playwright runs all 18 actions; CI documents the supported model.
- **Verification:** core Playwright tests (43 pass today) plus a negative test for the missing dependency.
- **Dependencies:** packaging decision (WP-13).

### WP-R10A — Routing and fallback diagnostics
- **Feature:** F06, F07
- **Priority:** P2
- **Required development:** persist routing decisions/rejections and fallback switches as durable session facts; surface them in the task panel; keep `fixed` mode non-switching.
- **Acceptance criteria:** a fallback shows the failed ref, rejection reason codes, and the chosen replacement; history survives reload; no fallback after visible output/tool start.
- **Verification:** `model-routing` tests (currently unrun), `session-runner-fallback` (pass), new projection tests.
- **Dependencies:** session event schema.

### WP-R10B — Visual evidence in verification
- **Feature:** F04, F13
- **Priority:** P2
- **Required development:** add a screenshot/visual check type or link artifacts to existing checks; no "passed" without a comparison or explicit human approval.
- **Acceptance criteria:** a task requiring visual proof fails verification when only a capture exists; an approved comparison can pass; artifacts are referenced by path.
- **Verification:** `verification` + `screenshot-compare` tests.
- **Dependencies:** `TaskVerification` schema.

### WP-R10C — Java semantics and semantic retrieval (only if still required)
- **Feature:** F11
- **Priority:** P2
- **Required development:** JDT/LSP bridge for semantic symbols/references; optional embedding index for code/knowledge.
- **Acceptance criteria:** Java go-to-definition/find-references answers from a language server on a large project; index remains incremental; no unbounded memory growth.
- **Verification:** Java fixture project tests; index freshness/status tests; performance benchmark.
- **Dependencies:** Java toolchain, LSP process supervision; embedding provider budget.

### WP-13A — Release verification
- **Feature:** F23, F24
- **Priority:** P1 (release gate)
- **Required development:** execute signed Windows build, macOS build + notarization, update feed consumption, rollback drill; fix only observed defects.
- **Acceptance criteria:** installed builds start on Windows and macOS; updates verify signatures; a bad release can be deactivated/minimum-pinned; uninstall leaves no orphaned service.
- **Verification:** `test:e2e:packaged`, `packaged.spec.ts`, update worker tests, manual platform checklists with recorded evidence.
- **Dependencies:** certificates, Apple credentials, release channel; macOS host.

### WP-13B — Platform verification matrix
- **Feature:** F23
- **Priority:** P1
- **Required development:** none beyond fixing what the matrix finds.
- **Acceptance criteria:** startup, sandbox self-test, provider/model selection, browser, path handling, CLI execution recorded on Windows and macOS.
- **Verification:** recorded per-platform runs; do not claim an untested platform.
- **Dependencies:** WP-13A.

### Deferred (P3)
- **F16 workflow engine:** not started; scope it against `schedule` + `TaskPlan` or retire it.
- **F21 remaining skills:** Jira/Azure DevOps, iCargo, automated test generation.
- **Marketplace item development:** only after WP-R08A/B.

## Release blockers (ordered)

1. Extension permission boundary (security).
2. Marketplace unreachable if Discover is a release requirement.
3. Browser/screenshot E2E not re-verified on the release commit.
4. No notification for background schedules when the UI is closed.
5. macOS and signed packaging unverified.
