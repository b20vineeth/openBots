# OpenBots Editor — Master Traceability & Coverage Matrix (OB to WP)

**Repository:** `D:\app\proj\openbots-dev`  
**Date:** 2026-10-27  
**Mode:** Documentation only. Explicit mapping between issue register (`OB-001`…`OB-024`) and work packages (`WP-01`…`WP-20`).

---

## 1. Traceability Summary

All 24 original audit issues from [OpenBots_Detailed_Issue_Fix_Plan.md](../OpenBots_Detailed_Issue_Fix_Plan.md) are categorized below by coverage state:
- **Covered (Active / Complete):** 16 issues mapped to actively planned, in-progress, or completed work packages.
- **Partially Covered:** 3 issues where technical dependencies or scoping boundaries limit full coverage in Phase 1.
- **Deferred:** 4 issues explicitly postponed out of the release train.
- **Unassigned / No Work Package Owner:** 0 issues (100% of issues have a designated work package owner, closure gate, or explicit deferral decision).

---

## 2. Complete Mapping Matrix

| Issue ID | Priority | Issue Register Title | Work Package Owner | Coverage Status | Rationale & Gating State |
| --- | --- | --- | --- | --- | --- |
| **OB-001** | P0 | Ripgrep search network download when offline | **WP-02** | **Covered (In Progress)** | Core offline packaging & Windows Unicode extraction fix committed (`ba76e99`, R01–R03). R04–R16 remaining to complete offline test assertions and build gates. |
| **OB-002** | P0 | Splash unit tests import Electron outside runtime | **Closed (Pre-existing)** | **Covered (Complete)** | Re-tested during master plan audit: `packages/desktop/test/startup-splash.test.ts` passes (3 pass, 0 fail) using `mock.module`. Guard maintained. |
| **OB-003** | P0 | Conflicting test-suite evidence | **WP-01**, **WP-03** | **Covered (Complete)** | WP-01 restored the compiler gate and WP-03 produced the reproducible baseline: 32/32 targets, 15,470 cases (14,190 pass, 93 fail, 1,187 skip) at `2e70336`. WP-03.06 closed the phase-B exit gate — all 93 failures carry a defect, owner and reason (`triage.json`) and all 1,187 skips carry a source-backed condition. No failure was allowlisted; the owning packages clear the defects. |
| **OB-004** | P0 | Memory reporting defect (totals reconcile) | **WP-04** | **Covered (Planned — review)** | Debug instrumentation exists in `packages/gui-extensions/src/debug/`. [`WP-04-PLAN.md`](./WP-04-PLAN.md) fixes the reconciliation identity (`total == Σ rows`, with shared/overlap and unmeasured shown explicitly), the live process table, and the measurement method. No production change yet; P1–P2 implementation remains. |
| **OB-005** | P0 | 4 GB Windows compatibility unverified | **WP-05** | **Partially Covered (Blocked on Hardware)** | Scoped under WP-05. Cannot be marked fully covered or closed until physical/VM 4 GB hardware is provisioned and D-07 thresholds are approved. |
| **OB-006** | P0 | Central Resource Governor missing | **WP-07** | **Covered (Queued)** | Scoped to provide bounded concurrency across sessions, subagents, and indexing. WP-04 now supplies its inputs: row kinds, cost reservations, pressure states, concurrency classes and cancellation/eviction levers ([`WP-04-PLAN.md`](./WP-04-PLAN.md) §6–§8). Enforcement is explicitly WP-07's, not WP-04's. |
| **OB-007** | P0 | LSP and editor intelligence | **WP-06** | **Partially Covered (Needs Approval D-04)** | Audit revealed LSP runtime is completely absent. Master plan recommends D-04 deferral and honest UI copy update rather than a 15–25 day rebuild. |
| **OB-008** | P1 | Centralized Notification Center | **WP-08** | **Covered (Queued)** | Built upon existing native/in-app notifier; adds persistent inbox following D-06 persistence decision. |
| **OB-009** | P1 | Unified Task Center | **WP-09** | **Covered (Queued)** | Scoped as a unified projection over existing session orchestration and PTY/agent processes. |
| **OB-010** | P1 | Unified Diagnostics Center | **WP-10** | **Covered (Queued)** | Aggregates existing tool-level and browser diagnostics into a single actionable surface. |
| **OB-011** | P1 | Auto-update pipeline | **WP-11** | **Covered (Needs Approval)** | Updater machinery exists in `packages/gui-extensions/src/updater/`. WP-11 verifies end-to-end flow once test channel and D-03 identity are approved. |
| **OB-012** | P1 | Multi-agent progress dashboard | **WP-12** | **Covered (Queued)** | Subagent tools exist in `packages/core/src/tool/plugin/subagent.ts`. WP-12 adds parent-child progress aggregation UI. |
| **OB-013** | P1 | Agent-driven Playwright test tools | **WP-13** | **Partially Covered (Needs Approval D-05)** | Browser GUI extension exists. WP-13 recommends CDP-first integration over heavy Playwright runners, pending D-05 sign-off. |
| **OB-014** | P1 | MCP catalog UI | **WP-14** | **Covered (Queued)** | Core manager works (`api.mcp.list`); WP-14 adds discovery catalog and approval workflows. |
| **OB-015** | P1 | DAP debugger and Test Explorer | None (**D-01**) | **Deferred** | Formally deferred under D-01. DAP is a massive subsystem without concrete audit evidence; out of release scope. |
| **OB-016** | P1 | Safe project deletion & workspace removal | **WP-15** | **Covered (Queued)** | Removal UI exists. WP-15 adds strict automated regression tests ensuring zero data loss and clean orphan cleanup. |
| **OB-017** | P1 | macOS runtime support | **WP-16** | **Covered (Blocked on Hardware)** | Packaging/signing config exists in `publish.yml`. Validation blocked until real macOS hardware or CI runner is available. |
| **OB-018** | P1 | Diff approval and recovery end-to-end | **WP-15** | **Covered (Queued)** | Turn diffs and approval flows exist in `packages/app/src/session/`. Tested under WP-15 regression suite. |
| **OB-019** | P1 | Cross-tool permissions and secret redaction | **WP-17** | **Covered (Queued)** | Permission system exists. WP-17 builds a consolidated offline security and leak-prevention test suite. |
| **OB-020** | P2 | Native desktop automation (UIA/Accessibility) | None (**D-02**) | **Deferred** | Formally deferred under D-02. Beyond scope of web/developer IDE release train. |
| **OB-021** | P2 | Enterprise connectors (Azure DevOps, Jira, Teams) | None (**D-02**) | **Deferred** | Formally deferred under D-02. |
| **OB-022** | P2 | Notes, reminders, knowledge base, reporting | None (**D-02**) | **Deferred** | Formally deferred under D-02. |
| **OB-023** | P1 | Same-host competitor memory comparison | **WP-18** | **Covered (Queued)** | Protocol and benchmark documentation defined under WP-18 using WP-04 methodology. |
| **OB-024** | P1 | Process naming (`openbots-cli.exe` vs `openbots`) | **WP-19** | **Covered (Needs Approval D-03)** | Documented in WP-19. Proposes brand-only external rename now, internal binary rename deferred to dedicated release. |

---

## 3. Work Packages Introduced Beyond Original Register

To maintain full transparency, any work packages that were not 1:1 mapped to legacy `OB-*` audit tickets are justified below:

1. **WP-01 (Restore typecheck gate):**  
   *Why needed:* The CI compiler gate (`bun run typecheck:tsc`) was failing with 67 errors across 24 test files in `packages/server` due to an untracked Effect request phantom type leak. This blocked reliable triage of OB-003 and all test-dependent packages.  
   *Status:* Completed.
2. **WP-20 (AI Provider CLI Connection and Model Discovery):**  
   *Why needed:* A fully developed provider/CLI integration (OpenAI Codex, Claude Code, Gemini CLI, Copilot CLI) existed uncommitted in the working tree (`packages/schema/src/cli.ts`, `packages/core/src/cli.ts`, `packages/server/src/handlers/cli.ts`, and `packages/app/src/providers/cli/`). It required an explicit work package owner to govern credential safety, model discovery boundaries, and audit acceptance criteria without contaminating other work packages.  
   *Status:* Queued for audit and security review.
