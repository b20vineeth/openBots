# OpenBots Issue Plan — Review and Implementation Plan

**Date:** 2026-10-27\
**Repository:** `D:\app\proj\openbots-dev`\
**Source document:** [OpenBots_Detailed_Issue_Fix_Plan.md](./OpenBots_Detailed_Issue_Fix_Plan.md)\
**Method:** read-only inspection of the current working tree, plus the focused commands recorded below.
This review changed no source files and did not edit the source plan.

---

## 1. Review of the source plan

The source plan is directionally sound: it separates reproducible defects from unverified audits and
puts safety gates around memory and destructive operations. It is, however, based on external reports
and is now partly stale. Three findings change the plan materially.

### 1.0 Current Implementation & Remediation Status (Grounded in Verified Evidence)

**Date of Verification:** 2026-10-27  
**Branch:** `compact-sidebar` · **HEAD:** `ba76e99c4681cff333685d5d7b92be51fda63e8c`  
**Working Tree State:** 68 dirty entries (29 modified + 17 deleted tracked screenshot paths, 22 untracked; 0 staged).

| Work Package / Task | Verified Status | Grounded Evidence & Reference | Summary of Progress & Outstanding Work |
| --- | --- | --- | --- |
| **WP-01** Restore typecheck gate | **COMPLETE** | `doc/fix/evidence/WP-01.md` | Fixed `ServerFetch.make` type leakage (`R = never`). `bun run typecheck:tsc` exit 0. Gate restored. |
| **WP-02** Offline ripgrep packaging | **IN PROGRESS** (Partial) | Commit `ba76e99`; `doc/fix/evidence/WP-02.md`, `WP-02-R01.md`, `WP-02-R02.md` | Core implementation & Windows Unicode `bsdtar` extraction fix committed (R01–R03 complete, 42 tests passing). 13 single-issue tasks (R04–R16) remain; T7 hardware-blocked. Next eligible implementation task: **R04**. |
| **WP-03** Test baseline | **READY FOR PLANNING** (Implementation on hold) | `doc/fix/planning/PLANNING-QUEUE.md` §2 | Prerequisites met (WP-01 complete). Implementation on hold pending explicit execution authorization. |
| **WP-04** Memory accounting | **QUEUED** | `packages/gui-extensions/src/debug/` | Tooling exists; measurement methodology, aggregate reporting, and capture script pending. |
| **WP-05** 4 GB Windows validation | **BLOCKED (NEEDS HARDWARE)** | `doc/fix/planning/DECISION-REGISTER.md` (D-07) | Blocked on real 4 GB Windows hardware / VM and threshold agreement. |
| **WP-06** LSP & language intelligence | **NEEDS APPROVAL** | `doc/fix/planning/DECISION-REGISTER.md` (D-04) | LSP client absent in repo. Master plan recommends deferral and honest UI copy update. |
| **WP-07** Resource governor | **QUEUED** | `doc/fix/planning/PLANNING-QUEUE.md` §2 | Architectural policy document required; awaits WP-04/WP-05 metrics. |
| **WP-08** Notification center | **QUEUED** | `doc/fix/planning/DECISION-REGISTER.md` (D-06) | Shell notifier exists; persistent inbox and navigation target pending D-06 decision. |
| **WP-09** Task center | **QUEUED** | `doc/fix/planning/PLANNING-QUEUE.md` §2 | Underpinning orchestration signals exist; projection UI not yet started. |
| **WP-10** Diagnostics center | **QUEUED** | `doc/fix/planning/PLANNING-QUEUE.md` §2 | Tool/browser diagnostics exist; unified aggregation center pending. |
| **WP-11** Updater verification | **NEEDS APPROVAL** | `doc/fix/planning/DECISION-REGISTER.md` (D-03) | Updater code complete; awaits signing keys, test channel, and WP-19 identity decision. |
| **WP-12** Multi-agent progress | **QUEUED** | `packages/core/src/tool/plugin/subagent.ts` | Child sessions supported; parent-child tree aggregation UI not yet built. |
| **WP-13** Embedded browser agent | **NEEDS APPROVAL** | `doc/fix/planning/DECISION-REGISTER.md` (D-05) | Browser GUI extension exists; agent tool surface and CDP choice await D-05 approval. |
| **WP-14** MCP catalog | **QUEUED** | `packages/app/src/settings/providers/extensions.tsx` | Core manager exists; browsable catalog and permission hardening queued. |
| **WP-15** Removal & checkpoint safety | **QUEUED** | `doc/fix/planning/PLANNING-QUEUE.md` §2 | UI deletion exists; end-to-end regression test suite queued. |
| **WP-16** macOS verification | **BLOCKED (NEEDS HARDWARE)** | `doc/fix/planning/PLANNING-QUEUE.md` §2 | Blocked on macOS runtime hardware / CI runner. |
| **WP-17** Security regression suite | **QUEUED** | `doc/fix/planning/PLANNING-QUEUE.md` §2 | Permission system exists; unified offline security test suite queued. |
| **WP-18** Competitor benchmarks | **QUEUED** | `doc/fix/planning/PLANNING-QUEUE.md` §2 | Awaits WP-04 standardized measurement protocol. |
| **WP-19** Packaging identity | **NEEDS APPROVAL** | `doc/fix/planning/DECISION-REGISTER.md` (D-03) | Awaits formal approval of sidecar binary naming vs brand-only rename. |
| **WP-20** AI provider CLI & discovery | **LANDED IN DEV** | Commit `d158a4b`; `doc/providers_models_settings/cli-connections.md` | Provider CLI detection, dialogs, model browser, and protocol endpoints landed in main working branch. |
| **WP-21** Todo Management (`todowrite`) | **READY FOR IMPLEMENTATION** (P1) | `doc/fix/planning/WP-21-24-CAPABILITY-PACKAGES.md` | Audit complete; tool implemented but disabled by default. Enable via feature flag, verify persistence & project isolation, add UI timeline card. |
| **WP-22** LSP Diagnostics & Symbols | **READY FOR IMPLEMENTATION** (P1) | `doc/fix/planning/WP-21-24-CAPABILITY-PACKAGES.md` | Supersedes WP-06 deferral recommendation. Implement lazy-loaded stdio JSON-RPC client, diagnostics accumulator, and symbol tools with auto-stop timer. |
| **WP-23** AST Code Outline | **READY FOR IMPLEMENTATION** (P2) | `doc/fix/planning/WP-21-24-CAPABILITY-PACKAGES.md` | Re-use LSP `documentSymbol` where available; fallback to bundled `web-tree-sitter` WASM without persistent daemons. |
| **WP-24** Documentation-Specific Retrieval | **READY FOR IMPLEMENTATION** (P2) | `doc/fix/planning/WP-21-24-CAPABILITY-PACKAGES.md` | Header-based Markdown section chunking, breadcrumb metadata, and low-memory SQLite FTS5/BM25 indexing. |
| **WP-25** Embedded Inline Browser Agent | **READY FOR IMPLEMENTATION** (P1) | `doc/fix/planning/WP-25-BROWSER-ARCHITECTURE.md` | Inline chat WebContentsView, read-only URL display, manual takeover handoff, single-instance view pooling for 4 GB RAM. |
| **WP-26** Codex-Style Agent Activity Timeline | **READY FOR IMPLEMENTATION** (P1) | `doc/fix/planning/WP-26-AGENT-ACTIVITY-ROADMAP.md` | Compact vertical activity rail, grouped file edits & shell execution, lazy diff drilldowns, 64 KB log clamping, zero CoT leakage. |

### 1.1 Correction: the check gate is already red, for a reason the audit did not name

`bun run typecheck:tsc`, the compiler CI uses (`.github/workflows/check.yml`), fails in
`packages/server`:

```
exit: 2
67 error TS lines across 24 test files
```

Every error has the same shape: a test body's Effect requires
`Request<"Requires", Service> | Scope`, while the shared harness in
`packages/core/test/lib/effect.ts` provides `Scope | TestConsole`. The requirement comes from
`ServerFetch.make` (`packages/server/src/fetch.ts`), whose returned handler's Effect carries the
`HttpRouter.Request` requirement. It is not a test-by-test mistake: all 24 files fail identically,
including files this branch never touched (`test/fetch.test.ts`, `test/config.test.ts`,
`test/worktree.test.ts`).

Consequences for the plan:

- "Reconcile 11 failing tests" (OB-003) cannot start until this is fixed; the failures the audit saw
  are downstream of it.
- The fix belongs in `ServerFetch.make` (return a web handler whose Effect is `R = never`), not in 67
  test call sites. That is a small, high-leverage change and is **WP-01**, not a test triage task.

### 1.2 Correction: splash tests already pass (OB-002 is stale)

`packages/desktop/test/startup-splash.test.ts` already isolates Electron through `mock.module` and
passes:

```
cd packages/desktop && bun test test/startup-splash.test.ts
3 pass, 0 fail, 17 expect() calls
```

The reported import failure is no longer reproducible. OB-002 is removed from the plan; keep the test
as a regression guard.

### 1.3 Correction: LSP is absent, not merely unverified (OB-007 is a build, not an audit)

The plan assumes an LSP client exists and needs verification. In this tree there is no LSP runtime:

- no `textDocument/`, `workspace/symbol`, or `InitializeParams` usage anywhere in `packages/**/src`;
- `packages/core/src/tool/plugin/edit.ts` and `write.ts` carry `TODO: ... after LSP runtime exists`;
- what exists is configuration and presentation only: `packages/schema/src/config/lsp.ts`,
  `packages/schema/src/config.ts`, the `lsp` permission action (`packages/tui/src/util/permission.ts`),
  a GUI status panel (`packages/gui-extensions/src/details/server-panel.tsx`), and
  `packages/app/src/runtime/server/sync.tsx` with `TODO: Restore LSP status when the V2 client
  exposes an LSP API`.

So OB-007 is the largest item in the register (process management, JSON-RPC, document sync,
diagnostics, completion, navigation, shutdown) and must be a scoped product decision, not a P0 fix.
It is split out as **WP-06**, defaulting to "defer, ship honest UI copy".

### 1.4 Verified state of the remaining register

| ID | Source status | Verified in this tree | Plan action |
| --- | --- | --- | --- |
| OB-001 | Reported broken | `packages/core/src/ripgrep/binary.ts` downloads `ripgrep-15.1.0-*` from GitHub releases at runtime when no `rg` is found, with no checksum and no offline path. Homebrew/AUR only declare the dependency. | Fix (WP-02) |
| OB-003 | Conflicting | `typecheck:tsc` exits 2 with 67 errors; test baseline cannot be trusted until WP-01 | Fix gate (WP-01), then baseline (WP-03) |
| OB-004 | Reporting defect | Memory tooling exists (`packages/gui-extensions/src/debug/main.ts` uses `app.getAppMetrics()`, heap snapshots; `bar.tsx` shows JS heap only). No documented definitions, no aggregate table, no reproducible capture script. | Tooling + method (WP-04) |
| OB-005 | Unverified | No 4 GB evidence in-repo; cannot be validated on this machine | Hardware gate (WP-05) |
| OB-006 | Unverified | No central governor. Per-session serialization exists (`packages/core/src/session/run-coordinator.ts`), different sessions run concurrently with no global bound; no memory-pressure signal; browser/PTY/MCP limits are local to their services. | Build (WP-07) |
| OB-007 | Unverified | No LSP runtime at all (see 1.3) | Decision + build (WP-06) |
| OB-008 | Unverified | Native OS notifications, sounds, Web-Locks/LocalStorage dedupe, server-derived unread and settings toggles exist (`packages/app/src/shell/notifications/*`), but only for sessions with an open tab and with no persistent inbox surface. | Extend (WP-08) |
| OB-009 | Unverified | Orchestration exists (`SessionRunCoordinator`, inbox, persistent PTY, subagent child sessions). No unified task list, no retry/cancel surface outside a session. | Projection UI (WP-09) |
| OB-010 | Unverified | No diagnostics center. Diagnostics exist as tool metadata in `packages/session-ui/src/tools/tool-renderer.tsx` and browser-panel diagnostics (`packages/gui-extensions/src/browser/diagnostics.ts`). | Build (WP-10) |
| OB-011 | Partial | Fully implemented updater (`packages/gui-extensions/src/updater/{main,machine,platform,section}.tsx`, `electron-updater` 6.8.9, channels, install/restart promises, machine tests). | Verify only (WP-11) |
| OB-012 | Partial | Subagent tool with child sessions (`packages/core/src/tool/plugin/subagent.ts`); individual timelines only | Build (WP-12) |
| OB-013 | Partial | Browser GUI extension with CDP/network/lighthouse/profiling (`packages/gui-extensions/src/browser/*`), Playwright only as an E2E harness. No agent tool. | Build (WP-13) |
| OB-014 | Partial | MCP manager UI (`packages/app/src/settings/providers/extensions.tsx`), core client with catalog timeouts, agent `mcp` tool. No installable catalog. | Build (WP-14) |
| OB-015 | Unverified | No DAP, no breakpoints, no Test Explorer | Defer (D-01) |
| OB-016 | Unverified | Workspace removal with impact inspection + confirmation (`settings/workspaces/workspaces.tsx`, `DialogDeleteWorkspace`), `projectV2.archive/restore`. | Regression tests (WP-15) |
| OB-017 | Unverified | macOS packaging and signing exist in `publish.yml`; no macOS runtime verification evidence here | Hardware/CI gate (WP-16) |
| OB-018 | Unverified | Approval flow in `packages/app/src/session/requests`; turn diffs in `session/timeline/turn-diffs` | Tests (WP-15) |
| OB-019 | Unverified | Permission system and saved-permission flow exist; no consolidated security regression suite | Test suite (WP-17) |
| OB-020–022 | Reported/unverified | Not in core release path | Deferred (D-02, D-03) |
| OB-023 | Unverified | No benchmark data | Protocol only (WP-18) |
| OB-024 | Follow-up | Confirmed in packaging: `electron-builder.config.ts` (artifact `openbots-desktop-*`, resources `openbots-cli*`), `desktop-cli.ts` (`executableName()`), `sidecar-probe.ts` (reads `openbots-cli.version`), `publish.yml` artifact names, and `services/update`. Product strings already say "OpenBots Editor". | Decision + staged plan (WP-19) |

### 1.5 Working-tree caution

The tree is dirty: 46 tracked files modified plus untracked directories, including an uncommitted
provider/CLI feature (provider settings, generated client, CLI routes) and in-flight session/protocol
work. Phase 0 must record and preserve those hunks. No work package below may stage unrelated files,
rewrite shared session semantics, or reformat files owned by in-flight work.

---

## 2. Work packages

Effort is a post-inspection estimate in engineer-days (one engineer), not a commitment.

### WP-01 — Restore the typecheck gate (P0, 0.5–1 day)

**Outcome:** `bun run typecheck:tsc` exits 0, so CI and every later gate mean something.

1. Reproduce in `packages/server`: 67 errors, 24 files, all the same `Request<"Requires", Service>`
   mismatch.
2. Fix at the source: make `ServerFetch.make` return a handler whose Effect requires nothing
   (`HttpEffect.toWebHandler*` currently leaks `HttpRouter.Request`). Prefer a typing/call-site change
   inside `fetch.ts`; do not add `as` casts in tests.
3. If the requirement is genuinely per-request, provide it inside the returned wrapper and keep the
   public type `(request: Request) => Promise<Response>`; the doc comment in `fetch.ts` already
   promises that shape.
4. Re-run `typecheck:tsc` in `packages/server`, then the root `bun run check`.

**Acceptance:** no error remains in `packages/server`; no test file is edited to silence the error; the
server test suite runs at least as well as before.

### WP-02 — Offline ripgrep (P0, 2–3 days) — OB-001

**Outcome:** search works with the network disconnected and never downloads at runtime in a packaged
build.

1. Add staged assets: mirror how native assets are collected in
   `packages/cli/script/node-assets.ts` and copied to desktop `resources/` in
   `packages/desktop/electron-builder.config.ts`, and stage `rg`/`rg.exe` for each target.
2. Change resolution order in `packages/core/src/ripgrep/binary.ts`: explicit packaged path (env from
   the launcher) → bundled sibling → system `PATH` → cached binary → typed, actionable error. No
   network in packaged builds.
3. Verify checksums at build time (reuse the `sha256` staging pattern already in
   `node-assets.ts`); pin version + license and record the source URL.
4. Keep cache download only for development, behind an explicit opt-in flag.
5. Tests: `PATH` without `rg`, empty cache, packaged env var set, corrupt binary (truncated file),
   and a network-refusing harness assertion. `packages/core/test/lib/effect.ts` already refuses
   non-loopback fetches, which is exactly the guard this needs.

**Acceptance:** `bun test test/tool-search.test.ts` passes with no `rg` on `PATH` and no cached binary;
no outbound request is attempted; failure message names the missing asset and the supported platforms.

### WP-03 — Reproducible test baseline (P0, 1–2 days) — OB-003

**Outcome:** one command produces the evidence the audit lacked.

1. Add `script/report-baseline.ts` (repo root) that records: `git rev-parse HEAD`, branch, dirty file
   list, Bun and TypeScript versions, per-package `bun test --reporter=junit` output, skip reasons,
   and whether the network was available.
2. Run it per package (root tests are intentionally blocked) and store the artifact under
   `doc/fix/baseline/<sha>/`.
3. Classify each failure as: product defect, harness defect, environment (network/hardware), or
   intentional skip. File a WP for anything unexplained. Do not change test outcomes to make the
   report green.

**Acceptance:** every failing/skipped test has an owner and a reason; no unexplained P0 failure.

### WP-04 — Memory accounting and budget (P0, 2–3 days) — OB-004

**Outcome:** a method that reconciles, and a UI table that matches it.

1. Define terms once in `doc/performance/memory-method.md`: working set, private working set, private
   bytes, shared pages; state explicitly that summed working sets are not deduplicated physical RAM.
2. Extend the existing debug extension (`packages/gui-extensions/src/debug/`) with a process table:
   PID, parent PID, type (main/renderer/GPU/server/LSP/PTY/MCP/browser), private bytes, working set,
   sampled-at; totals computed from the rows, with the dedupe caveat shown in the UI.
3. Add a capture script that samples at a fixed interval and writes JSON + a markdown summary (median,
   p95, peak, sample count). Reuse `app.getAppMetrics()` in the desktop and `process.memoryUsage()` in
   the server; the pieces already exist in `debug/main.ts`.
4. Re-derive the number in the audit: 34.09 + 213.39 + 163.22 + 174.16 + 37.80 + 16.86 = 639.52 MB.
   The table must sum to the same total as its rows, or explain the difference in the UI.

**Acceptance:** the row sum equals the displayed total; the method doc lets a second engineer reproduce
the number; no claim of deduplicated physical memory.

### WP-05 — 4 GB validation gate (P0, hardware-dependent) — OB-005

**Outcome:** measured evidence, or an explicit "unsupported" statement.

1. Provision a 4 GB Windows 11 VM or device (2 vCPU, no GPU, page file as shipped).
2. Run the matrix: cold start, 10 min idle, 1k/10k file repo, TypeScript LSP (only if WP-06 ships),
   streaming chat, one agent, two agents, build, browser panel, MCP, four-hour soak.
3. Record time-to-interactive, commit charge, process-tree private bytes, peak CPU, input latency,
   crashes. Use WP-04's script.
4. Agree numeric thresholds with product **before** the run; publish measured values only, with the
   hardware spec.

**Acceptance:** a published report with raw samples and a documented concurrency recommendation for
low-memory machines. Until then, no marketing or docs claim 4 GB support.

### WP-06 — LSP decision and MVP (Decision now; 15–25 days if approved) — OB-007

**Outcome:** either a real editor intelligence path, or honest copy that says it is unavailable.

**Decision (D-04):** LSP is a new subsystem, not a repair. Recommend deferring it out of the current
release, and in the meantime: hide "enabled" states that imply working diagnostics, keep the
configuration editor, and state that language intelligence is not available in the V2 app.

If approved:

1. New `packages/core/src/lsp/` service: server discovery from existing config
   (`packages/schema/src/config/lsp.ts`), spawn on demand, `initialize`/`initialized`, document
   open/change/close with debounce, shutdown on Location close, per-server memory cap, restart button.
2. Protocol: `server.lsp` group (status, diagnostics stream, completion, hover, definition,
   references, rename, formatting, code actions, symbols) with Location scoping.
3. Renderer: diagnostics list keyed by file, gutter markers, completion/hover in whatever editor the
   app uses today; reuse the `lsp` permission action (`tui/src/util/permission.ts`) so every request
   is gated.
4. Start with TypeScript/JavaScript only; Python second; Java explicitly out of the first cut.

**Acceptance:** on a real TS project — diagnostics appear, completion works, definition navigates,
rename applies, closing the workspace releases the server process, and a denied permission blocks the
request.

### WP-07 — Resource governor (P0/P1, 6–10 days) — OB-006

**Outcome:** bounded concurrency with backpressure, no silent data loss.

1. Write the policy first (`doc/architecture/resource-governor.md`): classes (session execution,
   subagent, PTY, MCP call, browser panel, indexing), owners (server for session work, desktop for its
   own subprocesses), limits per memory tier, queue behavior, cancellation semantics.
2. Add `packages/core/src/resource/` with an admission service: `admit(kind, key)`, release on scope
   close, bounded queue per class, and a pressure input (host free memory sampled by the owning
   process). Different sessions may still run concurrently within the class limit.
3. Wire the session coordinator to admission without changing its semantics; capacity refusal must
   queue, not drop. Never kill unsaved work; interruption stays user-initiated.
4. Surface state in the UI (waiting-for-capacity), and expose a read-only diagnostics snapshot.

**Acceptance:** N+1 sessions do not exceed the limit; queued work starts after release; cancel removes
it from the queue; no duplicate LSP/browser processes; under simulated pressure the UI stays
responsive.

### WP-08 — Notification center (P1, 4–6 days) — OB-008

**Outcome:** a persistent in-app inbox on top of the existing notifier, not a second notification
system.

1. Reuse `packages/app/src/shell/notifications/{notification,coordinator}.tsx`: route every producer
   (agent completion, failure, permission request, updater, MCP, terminal exit) through one typed
   `notify()` entry with project/session/task IDs and a navigation target.
2. Persist entries per profile with unread/read state, dedupe key (already implemented with Web Locks
   + LocalStorage), severity, and timestamps. Server-derived unread stays authoritative for sessions.
3. Add a bell/popover with All/Unread filters and "open" navigation; extend settings with quiet hours
   and per-category toggles next to the existing notification settings.
4. Keep native OS delivery as a channel; never include secrets in payloads.

**Acceptance:** one finished background task produces exactly one entry, survives restart, opens the
right session/task, respects preferences, and produces nothing while focused if configured so.

### WP-09 — Task center (P1, 6–9 days) — OB-009

**Outcome:** a projection over existing orchestration, not a new scheduler.

1. Inventory the data already available: session status, inbox items, execution claims, PTY sessions,
   subagent child sessions, MCP calls. Add a read model only for gaps.
2. Add a single panel listing queued/running/completed/failed with source, parent-child relation,
   timestamps, elapsed, and failure reason; virtualize it.
3. Cancel uses the existing interruption path. Retry is offered only where the existing prompt/admission
   path makes it idempotent; otherwise omit it rather than inventing semantics.
4. Keep project isolation: no cross-project rows unless "all projects" is explicit.

**Acceptance:** two concurrent agents and one build are visible and independently cancellable; rows
survive reload; clicking a row opens its session or terminal.

### WP-10 — Diagnostics center (P1, 6–9 days) — OB-010

**Outcome:** one place to see actionable errors, without duplicating source systems.

1. Aggregate: session execution failures, tool metadata diagnostics (already in
   `session-ui/src/tools/tool-renderer.tsx`), PTY exit codes, MCP errors, browser console errors
   (`gui-extensions/src/browser/diagnostics.ts`), and LSP diagnostics only if WP-06 ships.
2. Store per project with stable IDs so repeats dedupe and stale entries clear on a new run.
3. Navigation: file:line for code diagnostics, session/terminal for runtime failures.
4. Cap retained entries and virtualize; never persist secret-bearing payloads.

**Acceptance:** clicking a compiler error opens the right file/line; a fixed error disappears on the
next run; one project's errors never appear in another.

### WP-11 — Updater verification (P1, 2–3 days) — OB-011

**Outcome:** evidence that the existing updater is safe, or a list of concrete gaps.

1. Build a signed test channel and exercise: check → download → install prompt → restart →
   `before-quit-for-update`, then a deliberately corrupted download and a rollback.
2. Confirm channels (`prod`/`beta`/dev), architecture selection on Windows ARM64, and that workspace
   state survives an update.
3. Verify the enterprise/offline policy question; if no disable switch exists, add one settings entry.
4. Record the feed URL and signature verification in `doc/release/updater.md`.

**Acceptance:** signed update installs and restarts without corrupting workspaces; failed update leaves
the app runnable; no unsigned artifact is accepted.

### WP-12 — Multi-agent progress (P1, 4–6 days) — OB-012

**Outcome:** consolidated view of parent and child agents.

1. Build a tree from `parentID` relationships and the subagent completion markers already written by
   `packages/core/src/tool/plugin/subagent.ts`.
2. Show state, active tool, worktree/location, elapsed, and failure reason per node; cancel targets one
   node.
3. Reuse the virtualized timeline; no new polling loop — drive from existing events.

**Acceptance:** two concurrent subagents are visible, individually cancellable, and the tree reconciles
after reload without duplicate nodes.

### WP-13 — Agent browser tooling (P1, 6–12 days) — OB-013

**Outcome:** an agent can exercise a local app safely.

**Decision (D-05):** stage it. Phase 1 wraps the existing CDP browser extension (already policy-gated in
`browser/policy.ts`) as agent tools: open, navigate, click/type, screenshot, console/network capture,
scoped to a loopback URL. Phase 2 optionally adds a Playwright runner in a disposable directory.

1. New permission action (`browser_test`), executable allowlist, temp artifact directory, no
   production-code mutation.
2. Tools exposed through the existing tool registry with typed inputs (no shell string assembly).
3. Artifacts (screenshots, console log) stored per session and referenced from the transcript.

**Acceptance:** agent tests a local app and returns a screenshot plus console summary; a non-loopback
URL is refused; disabling the permission blocks every call.

### WP-14 — MCP catalog (P1, 5–8 days) — OB-014

**Outcome:** discoverable servers on top of the existing manager.

1. Ship a versioned, reviewed catalog (static JSON in the repo) with name, description, transport,
   command/URL, required env vars, and capability hints. No untrusted remote auto-install.
2. UI: browse/search, inspect permissions, add with an explicit confirmation, connection status from
   the existing MCP service, logs link.
3. Every tool from an added server stays behind the existing MCP permission prompts.

**Acceptance:** a catalog server can be added, connects, and its tool call is denied until approved;
a removed server leaves no orphan process.

### WP-15 — Removal, approvals, and checkpoints regression suite (P1, 3–5 days) — OB-016/OB-018

**Outcome:** destructive paths proven safe.

1. Tests for `DialogDeleteWorkspace` behavior: inspect impact, cancel, delete with sessions, delete
   without sessions, delete all, external worktree, read-only directory.
2. Tests for `projectV2.archive/restore`, orphaned sessions after removal, and re-adding a project.
3. Disposable-workspace checkpoint scenario: propose edit → review diff → reject → approve → rollback →
   restart → verify state.

**Acceptance:** no test deletes source files or conversations unexpectedly; every destructive action
has a reversible or explicitly confirmed path.

### WP-16 — macOS runtime verification (P1, hardware-dependent) — OB-017

**Outcome:** parity evidence, not inference from packaging.

1. Run a packaged build on macOS (arm64 and, if available, x64): startup, notifications, terminal,
   browser, MCP, worktrees, LSP if shipped.
2. Confirm signing/notarization and update feed behavior.
3. Record results in `doc/release/macos-verification.md` with machine and OS versions.

**Acceptance:** checklist signed off on real hardware; unsupported features documented.

### WP-17 — Security regression suite (P1, 5–8 days) — OB-019

**Outcome:** repeatable evidence for injection, redaction, and permission boundaries.

1. Fixtures: malicious tool output, secret-shaped strings in files/terminal output, symlink escape,
   path traversal, MCP tool escalation, browser credential exposure.
2. Assert redaction in renderer state and logs; assert prompts remain the only path for sensitive
   actions; assert denied permission produces no side effect.
3. Add to CI with a stable runtime budget.

**Acceptance:** each scenario has a failing-before/passing-after test, and none requires network.

### WP-18 — Competitor benchmark protocol (P1, 2–3 days, no product code) — OB-023

1. Fix machine, build versions, repo, and task script.
2. Run 3 repeats each; publish median/p95/peak working set and time-to-interactive with raw data.
3. State incomparable factors explicitly; do not publish single-run numbers.

**Acceptance:** a reproducible protocol another engineer can rerun.

### WP-19 — Packaging identity decision (P1, 1–2 days decision; rename 3–5 days if approved) — OB-024

**Verified coupling:** artifact names and resources in `electron-builder.config.ts`; executable/probe
names and version file in `desktop/src/main/service/desktop-cli.ts` and `sidecar-probe.ts`; release
artifact names in `.github/workflows/publish.yml`; update client in `services/update`; product strings
already "OpenBots Editor".

**Recommendation (D-03):** keep `openbots-cli` as the internal sidecar name for this release. Rename
user-visible installer/artifact names only. A full rename needs dual-name discovery (write and probe
both), a migration for the version file, updated workflows, and an update-feed cutover — schedule it
as a release-train change with rollback, not a drive-by rename.

### WP-20 — AI Provider CLI Connection and Model Discovery (P1, 1–2 days audit, 3–5 days hardening)

**Purpose and Scope:**
Establish a verified, secure AI provider connection architecture. Supports explicit authentication
modalities (API Key, OAuth account, and detected CLI toolchain), host-level CLI detection and state
tracking, per-connection model discovery dialogs, and persistent model selection.
Scope is strictly bounded to credential verification, sign-in lifecycle, and catalog browsing; it does
**not** route chat/prompt execution through provider CLIs (chat execution continues using direct
API/OAuth client paths).

**Existing Implementation to Preserve:**
An extensive implementation exists in the working tree and must be preserved:
- **Schema:** `packages/schema/src/cli.ts` (defining `CliState`, `CliInfo`, `CliAuthMethod`, `CliLoginAttempt`, `CliModel`, and `CliModelCatalog`).
- **Domain Engine & Process Control:** `packages/core/src/cli.ts` (fixed adapters for `codex`, `claude`, `gemini`, `copilot`; PATH-only executable resolution; parallel version/auth status probing with timeout and output caps; child process login management; URL parameter and token redaction).
- **Protocol & HTTP Layer:** `packages/protocol/src/groups/cli.ts`, registered in `packages/server/src/handlers/cli.ts`, `routes.ts`, `handlers.ts`, and client bindings generated via `bun run generate`.
- **Renderer UI & Presentation:** `packages/app/src/providers/cli/` (dialog, models, section, state, presentation, selection, `cli.css`), `packages/app/src/providers/models/browser.tsx`, and `packages/app/src/settings/providers/{providers,connect-menu,brand-icon}.tsx`.
- **Unit & Contract Tests:** `packages/core/test/cli.test.ts` (10 passing tests), `packages/server/test/cli.test.ts` (1 suite, 36 passing assertions), and `packages/app/src/providers/cli/presentation.test.ts` (4 passing tests).

**CLI Connection Workflow:**
1. Detection: Scans `PATH`/`PATHEXT` strictly for bare adapter names (`codex`, `claude`, `gemini`, `copilot`). Rejects absolute/relative paths, traversal tokens (`..`), and shell metacharacters.
2. Probing: Runs version (`--version` / `version`) and auth-status probes in parallel with 4s timeouts and 8 KB output caps. If a probe fails or an executable is absent, transitions to `error` or `not_installed`.
3. Login & Authentication: Initiates login attempts as child processes with `stdin: ignore`, 10-minute timeout, and 8 KB combined output caps. Attempts without documented verification commands (e.g. Gemini, Copilot) report explicitly as `unverified`.
4. Process Lifecycle: Active login attempts are held in a memory map bound to an Effect `Scope`. Cancellation closes the scope and SIGTERMs the process. Attempts expire after 10 minutes; completed attempts are retained for 60 seconds.

**Credential Security Requirements:**
- **Zero Raw Credentials in UI:** Child process output is scrubbed with `redact` to strip ANSI escapes, control characters, and secret-shaped tokens before reaching the renderer.
- **Safe URLs:** Any OAuth/device-flow URL emitted by a CLI process is sanitized via `safeUrl` to strip sensitive query parameters (`token`, `code`, `access_token`, `secret`).
- **No File-System Snoop:** The server and renderer must never read vendor configuration directories (`~/.codex`, `~/.claude`, Copilot, or Gemini local profile files).
- **No Shell Execution:** Commands and args are passed strictly as argv arrays to `execFile`; shells (`cmd.exe`, `sh`, `powershell`) are never invoked.

**Model Discovery and Refresh:**
- **API/OAuth Providers:** Reuses `/api/provider` and `/api/model`. The dialog displays live models with context window, reasoning/vision capabilities, and default indicators, writing selections directly to `useModels`.
- **CLI Providers:** Calls `/api/cli/:id/models`. Every item is marked `connection: "cli"`, `availability: "unverified"`, and `source: "catalog"`. The UI persistently displays an "Unverified catalog" banner explaining that account-tier model availability cannot be confirmed via CLI.
- **Filtering & Search:** Real-time search by model name/ID and capability chips (reasoning, vision, tool calling, structured output).
- **Refresh Flow:** API refresh triggers catalog re-sync; CLI refresh queries CLI status endpoints and re-fetches metadata.

**Failure Handling:**
- Disconnection / Process Death: Process errors are mapped to discrete `ConnectionStatus` states (`not_installed`, `not_authenticated`, `expired`, `unsupported_version`, `error`, `unverified`).
- Unverified CLIs: Providers lacking documented login verification return typed 400 errors or clear UI feedback rather than falsely reporting successful authentication.
- Request Boundaries: CLI routes are host-scoped; endpoints reject command injection or arbitrary environment overrides.

**Acceptance Criteria:**
1. No credentials or secret tokens ever leak into logs, client state, or rendered markup.
2. CLI login processes terminate cleanly on dialog dismissal, user cancellation, or timeout.
3. Model selection persistence (`cli-model-selection.v1`) is isolated from live agent chat execution until explicitly authorized.
4. All existing tests in `packages/core/test/cli.test.ts`, `packages/server/test/cli.test.ts`, and `packages/app` pass without regression.
5. `bun run typecheck:tsc` remains green across all modified packages.

**Dependencies and Approvals:**
- **Dependencies:** In-tree CLI feature work must be audited and committed under a scoped commit. Overlaps `WP-URL-02` (local-first model catalog).
- **Approvals Required:** Security review of credential sanitization and device-flow URL stripping before merging or advertising feature readiness.

**Verification Evidence:**
Documented in `doc/providers_models_settings/cli-connections.md`, including core unit test runs (10 pass), server contract tests (36 assertions pass), and SolidJS presentation tests (4 pass).

---

## 3. Sequence and gates

| Phase | Work | Exit gate |
| --- | --- | --- |
| 0 | Record current SHA, dirty files, Bun/TS versions; add `script/report-baseline.ts` (WP-03 scaffolding) | Baseline artifact stored; unrelated hunks untouched |
| 1 | WP-01, then re-run WP-03 | `bun run typecheck:tsc` exit 0; test failures classified |
| 2 | WP-02 (ripgrep) | Offline search test passes with no network and no cached binary |
| 3 | WP-04 + WP-05 (memory method, then 4 GB run) | Row/table totals reconcile; measured 4 GB report or explicit unsupported |
| 4 | WP-07 (governor) after WP-04 signals exist | Bounded concurrency, queue/cancel proven |
| 5 | WP-08, WP-09, WP-10 | Notification, task, and diagnostics surfaces pass their acceptance tests |
| 6 | WP-11, WP-12, WP-13, WP-14 | Update, agents, browser tooling, MCP workflow verified |
| 7 | WP-15, WP-16, WP-17, WP-18 | Destructive, macOS, security, benchmark gates signed off |
| 8 | WP-19 decision, WP-06 only if approved | Identity documented; LSP deferred or delivered behind a flag |

**Parallelism:** WP-04 and WP-05 can run beside WP-02. WP-08/09/10 must not start before WP-01,
because their tests need a working typecheck gate. WP-06 blocks WP-05's LSP row and WP-10's LSP source
only; both have fallbacks.

---

## 4. Decisions required before Phase 1 ends

1. **LSP (D-04):** approve the 15–25 day build or defer with honest UI copy. Recommendation: defer;
   the current UI must stop implying editor intelligence exists.
2. **Notification persistence (D-06):** per-device client persistence (fast, no schema change) vs
   server-durable (shared across clients). Recommendation: client persistence for v1; server unread
   state stays authoritative.
3. **Binary identity (D-03):** brand-only rename now vs full sidecar rename. Recommendation: brand-only;
   revisit in a dedicated release.
4. **Browser automation (D-05):** CDP-first (reuses gated existing code) vs Playwright runner (heavier,
   downloads browsers). Recommendation: CDP-first.
5. **4 GB hardware (D-07):** who provides the machine/VM, and the numeric thresholds for "usable".
   Without both, WP-05 cannot close.
6. **Debugger/Test Explorer (D-01):** defer. DAP is a new subsystem comparable in size to LSP, and the
   register gives it no user evidence beyond "missing".

---

## 5. Definition of done (every work package)

1. The failure is reproduced and recorded before the change.
2. The smallest scoped diff; no unrelated refactors; unrelated dirty hunks untouched.
3. Focused tests added at the layer that owns the behavior (core service test for core, server contract
   test for HTTP, renderer test where a harness exists).
4. `bun run typecheck:tsc` and `bun run lint` pass for touched packages.
5. Before/after measurement where the item is about memory, latency, or concurrency.
6. Evidence appended to `doc/fix/evidence/<WP>.md`: commands, outputs, raw numbers, residual risks,
   rollback plan.
7. No secrets in logs, fixtures, screenshots, or renderer state.

---

## 6. Risks

- **Red gate:** the repo currently fails its own CI typecheck. Every "tests pass" claim until WP-01 is
  conditional.
- **Dirty tree:** 46 modified files include session/protocol work; a broad formatter or rebase can
  destroy unrelated work.
- **Effect typing:** the `Request<"Requires", Service>` mismatch may need a small upstream-shaped fix;
  avoid papering over it with casts, which would hide the same bug at every call site.
- **Supply chain:** bundling `rg` adds binaries to the release; checksum, license, and architecture
  coverage must be part of the build, not an afterthought.
- **Scope creep:** LSP, DAP, Task/Diagnostics centers and the governor all invite redesigns of working
  orchestration. The plan deliberately builds projections and adapters, not replacements.
- **Hardware dependencies:** 4 GB and macOS gates can block for reasons outside engineering; report
  them as blocked, never as passed.

---

## 7. Non-goals

- Rewriting `SessionRunCoordinator`, inbox, or session execution semantics.
- Replacing the existing updater, MCP manager, notification notifier, or browser extension.
- Native desktop automation (UIA/Accessibility), enterprise connectors, notes/knowledge base.
- Any change that installs CLIs, language servers, or MCP servers without explicit user action.
