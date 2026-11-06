# OpenBots Editor — Planning Queue

**Repository:** `D:\app\proj\openbots-dev`
**Branch / HEAD at authoring time:** `compact-sidebar` / `64d1b8999771a42a9472e8bd4a45f56a15bb4a32` (working tree dirty: 75 entries)
**HEAD now (verified 2026-10-27):** `ba76e99c4681cff333685d5d7b92be51fda63e8c` — working tree dirty: **68 entries** (29 modified + 17 deleted tracked paths, 22 untracked, nothing staged)
**Date:** 2026-10-27
**Mode:** Planning only. This document authorises no implementation.

**Master timeline:** [MASTER-IMPLEMENTATION-TIMELINE.md](./MASTER-IMPLEMENTATION-TIMELINE.md) — WP-01…WP-26 status, dependencies, blocked gates and the next eligible tasks, reviewed 2026-10-28 against the evidence set and the working tree. That document is the consolidated status view; this queue keeps the per-package planning detail, the sequencing rules and the approvals outstanding, unchanged.

**Sources read to produce this queue**

1. [01-REPOSITORY-INSPECTION.md](./01-REPOSITORY-INSPECTION.md) — subsystem inspection, capability matrix, verified file inventory.
2. [WP-02-PLAN.md](./WP-02-PLAN.md) — the WP-02 implementation plan, including the revision pass (R1–R6, 15 tasks).
3. Existing master queue: [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) — WP-01…WP-19 with phases, gates and decisions D-01…D-07, derived from the register in [OpenBots_Detailed_Issue_Fix_Plan.md](../OpenBots_Detailed_Issue_Fix_Plan.md).

A **parallel track** also exists and is not duplicated here: [docs/url-independence/09-IMPLEMENTATION-WORK-PACKAGES.md](../../../docs/url-independence/09-IMPLEMENTATION-WORK-PACKAGES.md) defines `WP-URL-01`…`WP-URL-06` (runtime endpoint verification, local-first model catalog, provider independence, optional integrations, update infrastructure, release verification), with `WP-URL-01` already reported complete. Overlaps are noted per work package below as **URL track**.

---

## 0. Status vocabulary

To prevent ambiguity between scoping work and code changes, the planning queue enforces explicit lifecycle states:

| Status | Exact Definition & Operational Rule |
| --- | --- |
| **READY FOR PLANNING** | Prerequisites met; a detailed work package plan may be written and scheduled. **Does NOT authorize implementation.** |
| **READY FOR IMPLEMENTATION** | Plan is fully drafted, reviewed, dependencies cleared, and explicit user/stakeholder authorization to write code or tests has been granted. |
| **IN PROGRESS** | Code, tests, or documentation changes are actively underway or partially completed/committed. (e.g., WP-02). |
| **BLOCKED** | Cannot proceed due to missing physical hardware, external VMs, CI runner capabilities, or upstream blockers. (e.g., WP-05, WP-16, WP-02 Task T7). |
| **NEEDS APPROVAL** | Requires an explicit product, architecture, or policy decision recorded in the Decision Register before scheduling. (e.g., WP-06, WP-11, WP-13, WP-19). |
| **QUEUED** | Conceptually sound and prioritized, but waits on an upstream work package to complete first. |
| **COMPLETE** | Implementation committed, verification gates green, and evidence document recorded. (e.g., WP-01). |
| **DEFERRED** | Deliberately excluded from the current release train by recorded decision. (e.g., D-01, D-02). |

**Current Work Package Operational State:**
- **WP-02 is IN PROGRESS** (Core change committed as `ba76e99`; R01–R03 complete; R04–R16 remain; next eligible implementation step is **R04**).
- **WP-03 is COMPLETE** (WP-03.01–03.06 delivered; the phase-B exit gate closed on 2026-11-06 — every failure owned, every skip explained, nothing allowlisted).

---

## 1. Queue summary

| ID | Title | Priority | Complexity | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| WP-01 | Restore typecheck gate | P0 | 0.5–1 d | — | **COMPLETE** (evidence: `doc/fix/evidence/WP-01.md`) |
| WP-02 | Offline ripgrep packaging and search reliability | P0 | 2–3 d (9–11.5 d for the revised remainder) | — | **IN PROGRESS** — core change **COMMITTED** as `ba76e99` (18 paths); packaged Windows x64 evidenced; the proven Windows defect is fixed (R02/R03); **3 of 16 tasks complete, 13 remaining (R04–R16)** plus hardware-blocked T7; next eligible implementation: **R04**; evidence in `doc/fix/evidence/` |
| WP-03 | Test baseline | P0 | 1–2 d | WP-01 ✅; benefits from WP-02 landing | **COMPLETE** — 32/32 targets measured (25 pass, 7 fail; 15,470 cases: 14,190 pass, 93 fail, 1,187 skip); all failures owned and all skips explained via `triage.json` (evidence: `doc/fix/evidence/WP-03-06.md`) |
| WP-04 | Memory accounting | P0 | 2–3 d | WP-01 ✅; WP-02 R16 ✅ | **IN PROGRESS** — P1.01–P1.05, P2.01–P2.03 and D1–D3 complete; P2.05.01 design delivered (thresholds unapproved); P2.05 implementation **blocked** on AD-1…AD-4 |
| WP-05 | 4 GB Windows validation | P0 | 2–3 d run time | WP-04; real 4 GB hardware/VM | **BLOCKED** (Needs Hardware D-07) |
| WP-06 | LSP | P0 → decision | decision now; 15–25 d if approved | product decision D-04 | NEEDS APPROVAL |
| WP-07 | Resource governor | P0/P1 | 6–10 d | WP-04 signals; WP-05 tier data | QUEUED |
| WP-08 | Notification center | P1 | 4–6 d | WP-01 ✅; WP-09 for task targets (session-only v1 is possible) | QUEUED |
| WP-09 | Task center | P1 | 6–9 d | WP-01 ✅ | QUEUED |
| WP-10 | Diagnostics center | P1 | 6–9 d | WP-01 ✅; WP-06 only if LSP ships | QUEUED |
| WP-11 | Updater verification | P1 | 2–3 d | signed test channel; WP-19 naming decision | NEEDS APPROVAL |
| WP-12 | Multi-agent progress | P1 | 4–6 d | WP-01 ✅ | QUEUED |
| WP-13 | Embedded browser agent | P1 | 6–12 d | decision D-05; WP-17 for permission assertions | NEEDS APPROVAL |
| WP-14 | MCP catalog | P1 | 5–8 d | WP-17 for approval-path tests | QUEUED |
| WP-15 | Removal and checkpoint safety | P1 | 3–5 d | WP-01 ✅ | QUEUED |
| WP-16 | macOS verification | P1 | 1–2 d run time | macOS hardware or runner; WP-06 only for an LSP row | **BLOCKED** (Needs Hardware) |
| WP-17 | Security regression | P1 | 5–8 d | WP-01 ✅ | QUEUED |
| WP-18 | Competitor benchmarks | P1 | 2–3 d, no product code | WP-04 for the same metrics method | QUEUED |
| WP-19 | Packaging identity | P1 | 1–2 d decision; 3–5 d if renamed | product approval | NEEDS APPROVAL |
| WP-20 | AI provider CLI and model discovery | P1 | 1–2 d audit; 3–5 d hardening | Landed in dev (`d158a4b`) | LANDED IN DEV |
| WP-21 | Todo Management (`todowrite`) | P1 | 1–2 d | Implemented, disabled by default | READY FOR IMPLEMENTATION |
| WP-22 | LSP Diagnostics & Symbols | P1 | 5–8 d | WP-21 | READY FOR IMPLEMENTATION |
| WP-23 | AST Code Outline | P2 | 2–3 d | WP-22 (for LSP DocumentSymbol) | READY FOR IMPLEMENTATION |
| WP-24 | Documentation-Specific Retrieval | P2 | 3–4 d | WP-01 ✅ | READY FOR IMPLEMENTATION |
| WP-25 | Embedded Inline Browser Agent | P1 | 3–5 d | WP-01 ✅, Electron 44 | READY FOR IMPLEMENTATION |
| WP-26 | Codex-Style Agent Activity Timeline | P1 | 2–3 d | WP-01 ✅, session-ui | READY FOR IMPLEMENTATION |
| WP-27 | Test expectation and generated-artifact drift | P1 | 1–2 d | none | READY FOR PLANNING (created by the OB-003 triage, WP-03.06) |

**Deliberately not queued:** DAP debugger and Test Explorer (D-01, deferred in the master plan), native desktop automation, enterprise connectors, notes/knowledge base (OB-020–OB-022).

---

## 2. Work packages

### WP-02 — Offline ripgrep packaging and search reliability

**Objective:** search works with the network disconnected; a packaged Windows build carries a hash-verified ripgrep and never downloads one at runtime.
**Dependencies:** none upstream; it is itself the prerequisite for a trustworthy WP-03 baseline (a dirty, resettable tree cannot produce a reproducible baseline).
**Priority:** P0.
**Estimated complexity:** 2–3 days as originally scoped; the revised remainder is 9–11.5 days including the in-tree work already done.
**Planning status:** plan complete and reviewed ([WP-02-PLAN.md](./WP-02-PLAN.md), 15 tasks). The change set is landed; the remainder is decomposed into 16 single-issue tasks (R01–R16), 13 of them open.
**Required approval:** none was needed for the plan; the pre-commit diff review has since happened (R01, `ba76e99`). **Every remaining task (R04–R16) needs its own explicit authorization before implementation**, and this queue does not grant it.
**Expected planning document:** `doc/fix/planning/WP-02-PLAN.md` — already exists.
**Carry-in conditions (from the review pass):** ~~R1 blocker (Windows extraction passes an absolute archive path to bsdtar, losing HEAD's ANSI-codepage workaround)~~ — **RESOLVED (R02/R03)** — and R2–R6 (fallback must verify content; failure classification; failed resolution is memoized; T4 packaging check must not execute foreign-architecture code; `bun.lock` belongs to this work package; **applied by R01**). Of the open questions, **Q6 is applied**; **Q1 gates only R13, Q2 gates only R10/R11 and Q3 gates only R12**, and **Q1–Q4 are not approved**. R04–R09 and R14–R16 wait on nothing but authorization.
**URL track:** overlaps `WP-URL-01` (cold-boot and idle outbound-request audit) and `WP-URL-06` (release verification with a network monitor) on the offline/no-request assertions in R06 and R12 — reuse that method rather than building a second offline harness. WP-02's own "no outbound request" evidence is a closed-port proxy run, which the evidence document labels as not a packet capture.

**Code-review outcome (see [WP-02-REMAINING-TASKS.md](./WP-02-REMAINING-TASKS.md)):** the blocker is now **proven by measurement**, not inferred — System32 bsdtar turns a non-ASCII argument into `??`, and the proposed fix was verified to work in the same probe. Two corrections came out of it: the fix also needs the archive staged into the extraction directory (the build call site extracts somewhere other than where the archive lives), and three tasks (T6, T9, T11) need a binding-injection seam that does not exist yet. Q1 is partly answered by evidence — `publish.yml` distributes `openbots-node-cli-*`, which ships without ripgrep. Remaining work is decomposed into 16 single-issue tasks (R01–R16); **R01 landed (commit `ba76e99`) and R02/R03 completed, so R04 (binding-injection seam) is the next eligible step.**

### WP-03 — Test baseline

**Objective:** one reproducible command produces the evidence the audit lacked — per-package results, skip reasons, and a classification of every failure, so later work packages can distinguish real defects from noise.
**Dependencies:** WP-01 ✅ (the gate is green). Practically: the WP-02 core change is landed (`ba76e99`), so the baseline describes the branch rather than a resettable tree — the remaining WP-02 tasks (R04–R16) do not block it.
**Priority:** P0.
**Estimated complexity:** 1–2 days.
**Planning status:** **COMPLETE** — 32/32 targets measured and the phase-B exit gate met on 2026-11-06: 93/93 failing cases carry a defect, owner and reason and 1,187/1,187 skips carry a source-backed condition ([WP-03-06.md](../evidence/WP-03-06.md)). The seven cases no package owned created **WP-27**.
**Required approval:** granted and consumed; no further runner execution is authorised by this queue. Per-package approvals remain in §4.
**Expected planning document:** `doc/fix/planning/WP-03-PLAN.md`.
**Plan (2026-10-28):** [`WP-03-PLAN.md`](./WP-03-PLAN.md) now exists — WP-03.01 (audit and plan) is complete, WP-03.02–03.05 are pending, and implementation plus execution remain unauthorised. Status above is unchanged as a planning statement; the current status view is [MASTER-IMPLEMENTATION-TIMELINE.md](./MASTER-IMPLEMENTATION-TIMELINE.md).
**Notes from inspection:** the tree already contains modified test files (`packages/app/src/home/sessions/index.test.ts`, `packages/app/src/project-first/sidebar-state.test.ts`, `packages/app/src/session/list.test.ts`, `packages/cli/test/session-target.test.ts`, `packages/core/test/session-list.test.ts`) plus new untracked tests (`packages/core/test/cli.test.ts`, `packages/server/test/cli.test.ts`, `packages/core/test/ripgrep-binary.test.ts`) — the baseline must report these as in-flight rather than as regressions.
**URL track:** none.

### WP-04 — Memory accounting

**Objective:** a documented measurement method plus a UI process table whose displayed total reconciles with its rows, so no unverifiable memory claim survives into release notes.
**Dependencies:** WP-01 ✅. Feeds WP-05, WP-07, WP-18, and WP-02's T12 (search-index memory).
**Priority:** P0.
**Estimated complexity:** 2–3 days.
**Planning status:** **plan accepted; implementation in progress.** P1.01–P1.05, P2.01–P2.03 and both defects are complete: D1 (the Electron identity mismatch) and D2 (the live tree walk, now performed through the sidecar's process table) are fixed and runtime-verified, and the panel reports the whole app tree. D3 retains the first validated Electron capture under `doc/fix/memory-captures/`. P2.05.01 (the pressure design) is delivered, but its thresholds are unapproved — `D-07` is `NOT APPROVED` and no `AD-*` decision is recorded — so P2.05 (pressure states and counters) is **blocked** on AD-1…AD-8 ([WP-04-P2-05-PLAN.md](./WP-04-P2-05-PLAN.md), [WP-04-P2-05-02.md](../evidence/WP-04-P2-05-02.md)). Plan: [`WP-04-PLAN.md`](./WP-04-PLAN.md); evidence [WP-04-D1.md](../evidence/WP-04-D1.md), [WP-04-D2.md](../evidence/WP-04-D2.md).
**Required approval:** none for the plan; **implementation of enforcement (P3) requires approval**, and the numeric thresholds need D-07 sign-off before WP-05.
**Planning document:** `doc/fix/planning/WP-04-PLAN.md` ✅.
**Notes from inspection:** instrumentation exists and was verified — `packages/gui-extensions/src/debug/{metrics.ts,memory-infra.ts,server-heap.ts,bar.tsx}` with tests; the gap is method, aggregation, and a capture script, not a metrics source. **Correction:** `debug/metrics.ts` is provider telemetry (tokens/s, TTFT), not memory — it is not a memory source.
**Measured basis (WP-02 R16):** 100 000-entry index peaks at 391 MiB RSS (401.3 MiB when the build is interrupted), large grep output at 299.8 MiB, 2.0–2.5 KiB RSS per indexed path, and post-release RSS stays elevated (323 MiB → 156.6 MiB only after GC). No 4 GB limit is proven by these figures.

### WP-05 — 4 GB Windows validation

**Objective:** measured evidence on 4 GB hardware, or an explicit "unsupported" statement — never an inferred claim.
**Dependencies:** WP-04 (script and method); numeric thresholds agreed before the run.
**Priority:** P0.
**Estimated complexity:** 2–3 days of machine time plus procurement of the environment.
**Planning status:** not yet planned.
**Required approval:** **real 4 GB Windows hardware or VM**, plus product sign-off on the numeric thresholds for "usable" (decision D-07).
**Expected planning document:** `doc/fix/planning/WP-05-PLAN.md`.

### WP-06 — LSP

**Objective:** either a working language-intelligence path, or honest UI copy stating it is unavailable.
**Dependencies:** product decision D-04 (master-plan recommendation: defer). If approved it gates only WP-05's LSP row and the LSP source in WP-10.
**Priority:** P0 as a decision; the build itself is the largest single item in the queue.
**Estimated complexity:** decision now; **15–25 days if approved**.
**Planning status:** not planned; this work package requires **separate implementation approval** before any plan is written.
**Required approval:** separate implementation approval (explicit requirement for this work package).
**Expected planning document:** `doc/fix/planning/WP-06-PLAN.md`, only after approval.
**Notes from inspection:** LSP is **absent, not unverified** — no `textDocument/`, `InitializeParams`, or symbol usage exists in `packages/**/src`; what exists is configuration and presentation only (`packages/schema/src/config/lsp.ts`, the `lsp` permission action, a GUI status panel, and a renderer TODO). Regardless of the decision, the current UI must stop implying that diagnostics work.

### WP-07 — Resource governor

**Objective:** bounded concurrency with backpressure across session work, subagents, PTYs, MCP calls, browser panels and indexing — queued rather than dropped, with no silent data loss.
**Dependencies:** WP-04 (pressure signals), WP-05 (tier data). Must not change `SessionRunCoordinator` semantics.
**Priority:** P0/P1.
**Estimated complexity:** 6–10 days.
**Planning status:** not yet planned; the policy document comes first.
**Required approval:** the policy (classes, owners, limits per memory tier, queueing and cancellation semantics) before implementation.
**Expected planning document:** `doc/fix/planning/WP-07-PLAN.md`, plus `doc/architecture/resource-governor.md` as its first deliverable.
**Notes from inspection:** no governor exists today. `SessionRunCoordinator` serializes one session and runs different sessions concurrently with no global bound; PTY, browser and MCP limits are local to their services; `memory-infra.ts` observes but cannot enforce.

### WP-08 — Notification center

**Objective:** a persistent in-app inbox built on the existing notifier — one typed entry point, not a second notification system.
**Dependencies:** WP-01 ✅; WP-09 for task-level navigation targets (a session-only v1 can ship first).
**Priority:** P1.
**Estimated complexity:** 4–6 days.
**Planning status:** not yet planned.
**Required approval:** persistence decision D-06 — per-device client persistence (recommended) vs server-durable.
**Expected planning document:** `doc/fix/planning/WP-08-PLAN.md`.
**Notes from inspection:** `packages/app/src/shell/notifications/{coordinator.ts,notification.tsx}` already implement focus-aware delivery and Web-Locks plus localStorage de-duplication over session events; what is missing is the inbox, history, cross-subsystem aggregation and navigation targets.

### WP-09 — Task center

**Objective:** one panel showing queued, running, completed and failed work drawn from existing orchestration — a projection, not a new scheduler.
**Dependencies:** WP-01 ✅. Feeds WP-08's navigation targets.
**Priority:** P1.
**Estimated complexity:** 6–9 days.
**Planning status:** not yet planned.
**Required approval:** none, beyond the constraint that retry is offered only where the existing prompt/admission path makes it idempotent.
**Expected planning document:** `doc/fix/planning/WP-09-PLAN.md`.
**Notes from inspection:** the underlying signals exist — session status, inbox items, execution claims, persistent PTY sessions, subagent child sessions — but there is no unified list and no cancel/retry surface outside an open session.

### WP-10 — Diagnostics center

**Objective:** one place to see actionable errors, aggregating existing sources without duplicating them.
**Dependencies:** WP-01 ✅; WP-06 only if LSP ships (a fallback row must exist).
**Priority:** P1.
**Estimated complexity:** 6–9 days.
**Planning status:** not yet planned.
**Required approval:** none.
**Expected planning document:** `doc/fix/planning/WP-10-PLAN.md`.
**Notes from inspection:** sources verified as existing — tool metadata in `packages/session-ui/src/tools/tool-renderer.tsx` and browser diagnostics in `packages/gui-extensions/src/browser/diagnostics.ts`; the aggregation, stable IDs, retention caps and navigation do not exist.

### WP-11 — Updater verification

**Objective:** evidence that the existing updater is safe end-to-end (check, download, install, restart, rollback) or a concrete gap list.
**Dependencies:** a signed test channel; the WP-19 naming decision before any channel is published, because feed identity derives from artifact naming.
**Priority:** P1.
**Estimated complexity:** 2–3 days.
**Planning status:** not yet planned.
**Required approval:** access to signing identities and a test feed.
**Expected planning document:** `doc/fix/planning/WP-11-PLAN.md`, with results recorded in a new `doc/release/updater.md` (the `doc/release/` directory does not exist yet).
**Notes from inspection:** the machinery is present — `packages/gui-extensions/src/updater/{main,machine,platform}.ts` with `electron-updater` declared, plus the CLI updater in `packages/cli/src/services/updater.ts`. What is missing is end-to-end verification, not implementation.
**URL track:** overlaps `WP-URL-05` (OpenBots update infrastructure) — schedule against one of the two, and check whether `WP-URL-05` has already changed the feed before planning this.

### WP-12 — Multi-agent progress

**Objective:** a reconciled tree of parent and child agents with per-node state, active tool, elapsed time, failure reason and targeted cancellation.
**Dependencies:** WP-01 ✅.
**Priority:** P1.
**Estimated complexity:** 4–6 days.
**Planning status:** not yet planned.
**Required approval:** none. Must be driven by existing events — no new polling loop.
**Expected planning document:** `doc/fix/planning/WP-12-PLAN.md`.
**Notes from inspection:** the subagent tool with child sessions exists (`packages/core/src/tool/plugin/subagent.ts`); only individual timelines are rendered.

### WP-13 — Embedded browser agent

**Objective:** an agent can exercise a local app safely and return evidence — screenshot plus console and network summary.
**Dependencies:** decision D-05 (master-plan recommendation: CDP-first, reusing the existing policy-gated browser extension; Playwright as an optional later phase); WP-17 for the permission-failure assertions.
**Priority:** P1.
**Estimated complexity:** 6–12 days.
**Planning status:** not yet planned.
**Required approval:** the permission model for a new browser-test action, and confirmation that loopback scoping is enforced.
**Expected planning document:** `doc/fix/planning/WP-13-PLAN.md`.
**Notes from inspection:** a CDP-based browser extension already exists under `packages/gui-extensions/src/browser/`; what is missing is the agent-facing tool surface over it.

### WP-14 — MCP catalog

**Objective:** discoverable MCP servers on top of the existing manager, with no untrusted remote auto-install.
**Dependencies:** WP-17 for the approval-path tests.
**Priority:** P1.
**Estimated complexity:** 5–8 days.
**Planning status:** not yet planned.
**Required approval:** content review of any catalog shipped in-repo (third-party commands and URLs), plus the rule that every added server's tools stay behind existing permission prompts.
**Expected planning document:** `doc/fix/planning/WP-14-PLAN.md`.
**Notes from inspection:** server configuration and listing work (`api.mcp.list`, surfaced in `packages/app/src/new-session/mcp.ts` and the extensions settings page); there is no browsable catalog, search, or install flow.
**URL track:** overlaps `WP-URL-04` (optional integrations migration for web search and MCP).

### WP-15 — Removal and checkpoint safety

**Objective:** prove the destructive paths are safe — workspace/project removal, archive/restore, orphaned sessions, and the checkpoint flow (propose → review → reject → approve → rollback → restart).
**Dependencies:** WP-01 ✅.
**Priority:** P1.
**Estimated complexity:** 3–5 days.
**Planning status:** not yet planned.
**Required approval:** none; the tests must not create real conversations that outlive the run.
**Expected planning document:** `doc/fix/planning/WP-15-PLAN.md`.
**Notes from inspection:** the removal UI and `projectV2.archive/restore` exist; there is no regression suite covering them.

### WP-16 — macOS verification

**Objective:** parity evidence from a packaged build on real macOS hardware, not inference from packaging configuration.
**Dependencies:** macOS hardware or a runner. Only the LSP row depends on WP-06. WP-02's T7 contributes the ripgrep rows.
**Priority:** P1.
**Estimated complexity:** 1–2 days of machine time.
**Planning status:** not yet planned.
**Required approval:** **macOS runtime hardware or a runner** (explicit requirement for this work package).
**Expected planning document:** `doc/fix/planning/WP-16-PLAN.md`, results in a new `doc/release/macos-verification.md` (the `doc/release/` directory does not exist yet).
**Notes from inspection:** Windows-only verification is possible on this machine; every macOS and Windows-ARM64 cell must be reported as unexecuted rather than passed.

### WP-17 — Security regression suite

**Objective:** repeatable, offline evidence for injection, redaction and permission boundaries.
**Dependencies:** WP-01 ✅. Feeds WP-13 and WP-14.
**Priority:** P1.
**Estimated complexity:** 5–8 days.
**Planning status:** not yet planned.
**Required approval:** none.
**Expected planning document:** `doc/fix/planning/WP-17-PLAN.md`.
**Notes from inspection:** the permission and saved-permission systems exist and are substantial; the missing piece is a consolidated suite. Candidate fixtures already have real surfaces to attack: executable resolution and trust rules in `packages/core/src/ripgrep/binary.ts`, MCP tool escalation, symlink escape via `packages/core/src/filesystem/protected.ts`, and secret-shaped strings in terminal output.

### WP-18 — Competitor benchmarks

**Objective:** a reproducible benchmark protocol (fixed machine, versions, repo, task script; three repeats; median/p95/peak with raw data).
**Dependencies:** WP-04 for the same metrics method — otherwise the numbers are not comparable.
**Priority:** P1.
**Estimated complexity:** 2–3 days, no product code.
**Planning status:** not yet planned.
**Required approval:** none; publication must state incomparable factors and must not use single-run numbers.
**Expected planning document:** `doc/fix/planning/WP-18-PLAN.md` (protocol document).

### WP-19 — Packaging identity

**Objective:** settle the product/binary identity question: brand-only rename now (recommended) versus a full sidecar rename.
**Dependencies:** none technical, but it must be decided **before** WP-11 publishes a feed and before further asset-path work (WP-02 T4, WP-16 packaging).
**Priority:** P1.
**Estimated complexity:** 1–2 days for the decision; 3–5 days if a rename is approved.
**Planning status:** not yet planned.
**Required approval:** **explicit approval for compatibility-sensitive identity changes** (explicit requirement for this work package). A rename needs dual-name discovery, a version-file migration, updated workflows, an update-feed cutover and a rollback plan.
**Expected planning document:** `doc/fix/planning/WP-19-PLAN.md`, plus a decision record.
**Notes from inspection:** the coupling is verified — artifact and resource names in `packages/desktop/electron-builder.config.ts`, the executable/probe/version names in `packages/desktop/src/main/service/{desktop-cli.ts,sidecar-probe.ts}`, and the update client. Product strings already read "OpenBots Editor".

### WP-20 — AI provider CLI and model discovery

**Objective:** a verified provider connection surface: API-key and CLI authentication, CLI detection with version and support checks, connection states that are not a single boolean, provider-specific model discovery, model selection persistence, and disconnect — without exposing credentials in the renderer.
**Dependencies:** the CLI connection feature currently existing only in the working tree must land first, otherwise the audit has no stable target. Overlaps the URL track's `WP-URL-02` (local-first model catalog).
**Priority:** P1.
**Estimated complexity:** 1–2 days for the audit; 3–5 days for hardening — the estimate firms up only after the audit.
**Planning status:** not yet planned. Inspection established that the feature is **not** UI-only: `packages/app/src/providers/cli/state.ts` calls `sdk.api.cli.list(...)` through the generated client, the protocol group `packages/protocol/src/groups/cli.ts` and the server handler `packages/server/src/handlers/cli.ts` to `packages/core/src/cli.ts`.
**Required approval:** security review of credential handling, specifically that no CLI output, token or detected credential path reaches the renderer, logs, or persisted client state.
**Expected planning document:** `doc/fix/planning/WP-20-PLAN.md`, restricted to an audit-first scope until the audit reports.

---

### WP-27 — Test expectation and generated-artifact drift

**Objective:** clear the defects that no pre-existing work package owned after the fork and the workspace rename, so the baseline stops reporting them as unattributed.
**Dependencies:** none upstream. Created by the OB-003 triage (WP-03.06) because the phase-B exit gate requires an owner for every failing test; scheduling follows the queue's normal rules.
**Priority:** P1.
**Estimated complexity:** 1–2 days for 7 cases.
**Planning status:** not yet planned.
**Required approval:** none for planning; implementation authorization as usual.
**Expected planning document:** `doc/fix/planning/WP-27-PLAN.md`.
**Owned baseline defects (recorded in the run's `triage.json`):** D08 app layout route fixture (`app`), D09 theme provider seam (`app`), D10 ACP `Internal service failure` (`cli`), D11 generated client API-group drift, D12 generated client Effect decode `total`, D13 schema event-manifest drift, D14 `@opencode/script` highlights fixture.
**Not owned here:** D01 ripgrep → WP-02; D02 home-isolation leak and D03 `pwsh` capability → WP-03 (test harness); D04 updater → WP-11; D05/D06 provider and model-catalogue drift → WP-20; D07 stale `packages/ui` asset path → WP-19.
**Notes:** every owned case stays `FAILED` in the baseline. An owner is an attribution, not an exemption; `known-failures.json` remains empty.

---

## 3. Sequencing and gates

Adapted from the master plan's phases, with WP-02's review conditions and this inspection's findings folded in.

| Phase | Work | Exit gate |
| --- | --- | --- |
| A — Land what exists | WP-02 T1 (scoped commit, including `bun.lock`) + the R1 extraction fix — **COMPLETE 2026-10-27** (R01 `ba76e99`, R02/R03) | The offline guarantee is a property of the branch; the non-ASCII extraction path works — **both met** |
| B — Baseline | WP-03 | Every failing or skipped test has an owner and a reason; no unexplained P0 failure |
| C — Truth about resources | WP-04, then WP-05 | Row totals reconcile with the displayed total; a measured 4 GB report or an explicit "unsupported" |
| D — Bounded execution | WP-07, after WP-04 signals exist | N+1 sessions never exceed the limit; queued work starts on release; cancel removes it |
| E — Surfaces | WP-08, WP-09, WP-10 | Each surface passes its own acceptance tests |
| F — Ecosystem and evidence | WP-11, WP-12, WP-13, WP-14 | Update, agent progress, browser tooling and MCP workflows verified |
| G — Safety and parity | WP-15, WP-16, WP-17, WP-18 | Destructive, macOS, security and benchmark gates signed off |
| H — Identity and decisions | WP-19, WP-06 (only if approved), WP-20 audit | Identity documented; LSP deferred or delivered behind a flag; provider/CLI audit reported |

**Ordering rules**

1. ~~Nothing in phase B or later should be planned against a tree that can still be reset. Landing WP-02 is the first action of phase A.~~ **Discharged:** the WP-02 core change is committed, so phase A is closed and phase B is no longer blocked by it. Note that phase A did **not** end with a clean tree: 68 entries remain uncommitted (other feature streams and these planning records), so every later work package must still stage explicit paths only.
1a. **WP-02 continues in parallel.** R04–R16 are code and documentation tasks that do not gate phase B: R04 is the next eligible implementation step, and Q1/Q2/Q3 gate only R13/R10–R11/R12 respectively.
2. WP-08, WP-09 and WP-10 need WP-01's green gate (met) and WP-03's classification to avoid chasing known noise.
3. WP-05 cannot close without hardware **and** pre-agreed thresholds; until then no documentation may claim 4 GB support.
4. WP-11 must not publish a channel before WP-19 settles the naming, or the feed identity is built on a name that is about to change.
5. WP-06 gates only WP-05's LSP row and WP-10's LSP source; both have fallbacks, so its decision should not hold up other work.
6. WP-13 and WP-14 land after WP-17 so their permission boundaries arrive with tests rather than before them.
7. WP-18 must use WP-04's method, or its numbers are not comparable with anything else published.

**Parallelism that is safe:** WP-04 can run beside WP-03 (different artifacts). WP-17, WP-15 and WP-12 touch disjoint areas and can run in sequence within phase F/G without blocking each other.

---

## 4. Approvals outstanding

| Work package | Approval required |
| --- | --- |
| WP-05 | Real 4 GB Windows hardware or VM, and product sign-off on numeric thresholds (D-07) |
| WP-06 | **Separate implementation approval** before a plan is written; product decision D-04 |
| WP-07 | Policy approval: limits per memory tier, queueing and cancellation semantics |
| WP-08 | Persistence decision D-06 (client-local recommended vs server-durable) |
| WP-11 | Signing identities and a test feed |
| WP-13 | Permission-model approval for a new browser-test action; decision D-05 (CDP-first recommended) |
| WP-14 | Content review of any catalog shipped in-repo |
| WP-16 | **macOS runtime hardware or a runner** |
| WP-19 | **Approval for compatibility-sensitive identity changes** |
| WP-20 | Security review of provider CLI credential handling |

---

## 5. Global preconditions and cautions

1. **Working tree.** 68 entries are uncommitted (as verified 2026-10-27): 29 modified and 17 deleted tracked paths plus 22 untracked, covering two remaining feature streams (provider/CLI connections, project sidebar) and these untracked planning and evidence records. The offline-ripgrep stream is now **committed** (`ba76e99`) and none of the remaining entries is a WP-02 path. Every work package must stage only its own hunks and must not reformat files owned by in-flight work.
2. **Baseline honesty.** The typecheck gate is green as of WP-01, but the test files in the tree are themselves mid-change; a baseline taken before phase A describes a tree that may not exist tomorrow.
3. **Hardware.** WP-05 and WP-16 cannot be satisfied on this machine. Report them as blocked or unexecuted — never as passed. The same rule applies to Windows ARM64 and macOS cells inside WP-02.
4. **Measure before restricting.** WP-07 and WP-02's T12 both depend on WP-04's measurements. Neither may introduce a limit that no measurement justifies.
5. **Projections, not replacements.** WP-08, WP-09, WP-10 and WP-12 build read models over existing orchestration. Rewriting `SessionRunCoordinator`, the inbox, session execution semantics, the updater, the MCP manager, the notifier or the browser extension is a non-goal.
6. **Definition of done.** Unchanged from the master plan: reproduce before changing; smallest scoped diff; focused tests at the owning layer; `typecheck:tsc` and lint green for touched packages; before/after measurement for memory, latency or concurrency items; evidence appended to `doc/fix/evidence/<WP>.md`; no secrets anywhere.

---

## 6. Next action

Two answers are needed, and they are separate:

1. **WP-03 — Test baseline is COMPLETE** (WP-03.01–03.06; [WP-03-PLAN.md](./WP-03-PLAN.md), [WP-03-06.md](../evidence/WP-03-06.md)). The phase-B exit gate closed on 2026-11-06: all 93 failing cases carry a defect, owner and reason, and all 1,187 skipped cases are explained by 37 source-backed conditions, with no failure allowlisted and no test edited. **WP-27** was created for the seven cases no existing package owned.
2. **WP-02 R04 — injectable ripgrep binding** is the next eligible *task inside* an in-flight work package. WP-02 is **PARTIAL / IN PROGRESS**: R01–R03 are complete, R04–R16 are not started, and T7 is hardware-blocked. R04 unblocks R05, R06 and R07 and needs its own authorization.

WP-02 is therefore not a new planning item, but it is still open: it needs R04 onward, and its decisions Q1–Q4 remain unanswered (**not approved**), with Q6 already applied by R01.

**Status reconciliation (2026-10-28):** [MASTER-IMPLEMENTATION-TIMELINE.md](./MASTER-IMPLEMENTATION-TIMELINE.md) §6–§7 records that R04 and R16 are now complete as well, so **no remaining WP-02 task is unblocked** — R07 waits on Q4, R10/R11 on Q2, R12 on Q3, R13/R14 on Q1, and R15 on R07. The same document lists the currently eligible tasks (WP-03, WP-04 P1.01, WP-09). Nothing above in this section is withdrawn; the two answers in §6 remain separate.
