# OpenBots Editor --- Detailed Issue Fix Plan

**Date:** 2026-10-27\
**Repository:** `D:\app\proj\openbots-dev`\
**Target:** Windows 11, 4 GB RAM, no dedicated GPU\
**Evidence:** User-supplied feature audits
(`Pasted markdown(20261027-071637).md` and
`Pasted markdown(20261027-071934).md`). No source code was changed and
reported test results were not independently reproduced.

## Executive summary

**Immediate fixes:** offline ripgrep, Electron splash test harness, test
failure reconciliation, memory accounting, and minimum-RAM validation.\
**Audit before implementation:** centralized notifications, LSP, Task
Center, Diagnostics Center, Resource Governor, safe project removal.\
**Next enhancements:** auto-update, multi-agent dashboard, agent-driven
Playwright, MCP catalog, DAP/Test Explorer.\
**Later:** native desktop automation and enterprise connectors.

**Status terms:** Reported broken = failure described by audit; Partial
= functionality exists but incomplete; Unverified = no sufficient audit
evidence. Missing audit evidence is not proof of missing implementation.

## Issue register

  -----------------------------------------------------------------------------------------------
  ID             Priority       Status         Issue                       Action
  -------------- -------------- -------------- --------------------------- ----------------------
  OB-001         P0             Reported       Ripgrep search attempts     Package verified
                                broken         network download when       executable; test
                                               offline                     offline

  OB-002         P0             Reported       Splash unit tests import    Isolate/mocks Electron
                                broken         Electron outside Electron   APIs
                                               runtime                     

  OB-003         P0             Conflicting    Earlier combined tests: 61  Identify every failed
                                evidence       pass, 63 skip, 11 fail      and skipped test

  OB-004         P0             Reporting      Memory total 604.68 MB vs   Reconcile accounting
                                defect         listed values summing       
                                               639.52 MB                   

  OB-005         P0             Unverified     4 GB compatibility inferred Test on constrained 4
                                               from 16 GB machine          GB Windows

  OB-006         P0             Unverified     Central Resource Governor   Inspect then implement
                                                                           gaps

  OB-007         P0             Unverified     LSP and editor intelligence Audit language servers
                                                                           and editor

  OB-008         P0             Unverified     Centralized Notification    Audit existing native
                                               Center                      and in-app
                                                                           notifications

  OB-009         P1             Unverified     Unified Task Center         Map agents, terminal,
                                                                           builds, MCP tasks

  OB-010         P1             Unverified     Unified Diagnostics Center  Map
                                                                           LSP/build/test/agent
                                                                           errors

  OB-011         P1             Partial        Auto-update pipeline        Verify signing,
                                                                           download, restart,
                                                                           recovery

  OB-012         P1             Partial        Multi-agent progress        Consolidate
                                               dashboard                   agent/worktree
                                                                           progress

  OB-013         P1             Partial        Agent-driven Playwright     Add permissioned test
                                               test tools                  workflow

  OB-014         P1             Partial        MCP catalog UI              Add discovery,
                                                                           permissions,
                                                                           connection status

  OB-015         P1             Unverified     DAP debugger and Test       Inventory and test
                                               Explorer                    

  OB-016         P1             Unverified     Safe project deletion       Test files,
                                                                           conversations and
                                                                           worktrees

  OB-017         P1             Unverified     macOS runtime support       Verify on actual macOS
                                                                           machine

  OB-018         P1             Unverified     Diff approval and recovery  Test disposable
                                               end-to-end                  workspace

  OB-019         P1             Unverified     Cross-tool permissions and  Threat model and
                                               secret redaction            regression tests

  OB-020         P2             Reported       Native desktop automation   Optional Windows
                                missing                                    UIA/macOS
                                                                           Accessibility

  OB-021         P2             Reported       Azure                       Verify policy and auth
                                missing        DevOps/Jira/Outlook/Teams   
                                               connectors                  

  OB-022         P2             Unverified     Notes, reminders, knowledge Product roadmap audit
                                               base, reporting             

  OB-023         P1             Unverified     Same-host competitor memory Reproducible benchmark
                                               comparison                  

  OB-024         P1             Follow-up      Process still named         Check
                                               `openbots-cli.exe` in audit packaging/branding
  -----------------------------------------------------------------------------------------------

## Detailed remediation requirements

### OB-001 --- Offline ripgrep (P0)

**Evidence:** Audit reports `glob` and `grep` failures when ripgrep is
missing and resolver downloads a GitHub release.\
**Inspect:** `packages/core/src/ripgrep/`,
`packages/core/src/tool/plugin/glob.ts`,
`packages/core/src/tool/plugin/grep.ts`,
`packages/core/test/tool-search.test.ts`.

1.  Reproduce exact failing tests and capture error stack.
2.  Audit executable resolution in development and packaged builds.
3.  Pin approved binaries, checksums, licenses and target architectures.
4.  Bundle binaries during build; avoid runtime network fetches.
5.  Use deterministic resolver precedence; handle missing/corrupt
    executable gracefully.
6.  Test offline, paths with spaces, Windows packaging, unsupported OS,
    and permissions.

**Test:** `bun --cwd packages/core test test/tool-search.test.ts`\
**Acceptance:** Search works with network disconnected; zero runtime
downloads; no crash when executable unavailable.

### OB-002 --- Splash test harness (P0)

**Evidence:** Audit reports Bun error importing Electron in
`startup-splash.test.ts`.\
**Inspect:** `packages/desktop/src/main/windows/splash.ts` and actual
test path.

1.  Reproduce stack trace.
2.  Introduce targeted Electron mocks or a testable adapter, not a
    production workaround.
3.  Test 420×260 centered non-maximized splash, watchdog, retry, error
    and transition.
4.  Run unit and actual Electron integration tests separately.

**Acceptance:** Bun tests pass; real Electron startup works; no
fullscreen regression or duplicate windows.

### OB-003 --- Test-suite reconciliation (P0)

The first audit reports 61 passed / 63 skipped / 11 failed in combined
shell/subagent/search testing; the second lists separate passing shell
and subagent suites. Capture git SHA, Bun version, full per-test
results, skip reasons, and network conditions. Do not assume all 11
failures share the ripgrep root cause.

**Acceptance:** Every failure explained; no unexplained P0 failures;
skipped tests tracked.

### OB-004 --- Memory accounting correction (P0)

The reported process working sets are 34.09 + 213.39 + 163.22 + 174.16 +
37.80 + 16.86 = **639.52 MB**, not 604.68 MB.

1.  Define Working Set vs Private Working Set vs Private Bytes.
2.  Capture PID, parent PID, executable, timestamp, private bytes and
    working set.
3.  Include agent daemon, LSP, terminals, MCP and browser subprocesses.
4.  Report median, p95, peak and sampling interval.
5.  Avoid treating summed working sets as deduplicated physical RAM.

**Acceptance:** Totals reconcile; method is reproducible.

### OB-005 --- 4 GB compatibility (P0)

**Evidence:** Existing audit ran on \~16.48 GB RAM. It cannot prove
performance on 4 GB hardware.

Test: cold startup, idle 10 minutes, 1k/10k file repositories,
TypeScript LSP, Java LSP, streaming chat, one coding agent, two agents,
builds, browser automation, MCP, and four-hour use.

Measure system commit, process-tree private bytes, working sets, peak
CPU, time-to-interactive, input latency, crashes and recovery.

**Acceptance:** Demonstrated usable behavior on constrained Windows 11
with documented feature concurrency limits.

### OB-006 --- Resource Governor (P0, audit first)

Check for central memory-pressure detection, agent admission queue,
LSP/browser limits, indexing throttling, cache eviction, task
cancellation and cleanup.

**If absent:** implement one central controller. For 4 GB hardware,
default to one heavy task at a time until benchmarks support more. Never
kill unsaved user work silently.

**Acceptance:** Bounded concurrent processes, no duplicate LSP servers,
responsive UI, predictable cancellation.

### OB-007 --- LSP (P0, audit first)

Find actual editor component and LSP client. Verify document
open/change/close sync, completion, hover, go-to-definition, references,
rename, formatting, code actions, diagnostics, workspace symbols, server
restart and resource limits.

Start with TypeScript/JavaScript and Python; assess Java separately
because language-server memory can be high.

**Acceptance:** Open real project, see diagnostics, autocomplete,
navigate definition, rename symbol, close workspace and release server
process.

### OB-008 --- Central Notification Center (P0, audit first)

Native Electron notifications are reported working, but unified
persistent notifications are not established.

Audit event producers: agents, approvals, MCP, builds, tests, LSP,
reminders, updater and task failures.

If missing, create typed notification service with persistence,
unread/read state, deduplication, severity, project/task IDs, navigation
links, privacy-safe payloads, preferences, quiet hours and native
notification bridge.

**Acceptance:** One completed background task creates one notification;
survives restart; click opens task; preferences respected.

### OB-009 --- Task Center (P1, audit first)

Inspect `SessionRunCoordinator`, session inbox, PTY tasks, MCP
operations and background agents. Prefer a unified UI projection over
replacing working orchestration.

**Acceptance:** Show queued/running/completed/failed tasks, parent-child
agents, timestamps, cancel, retry and history.

### OB-010 --- Diagnostics Center (P1, audit first)

Aggregate LSP diagnostics, compiler errors, test failures, terminal
exits, MCP errors, browser console issues and agent failures with
file/line navigation.

**Acceptance:** Clicking an error opens correct file or task; stale
errors clear; project isolation maintained.

### OB-011 --- Auto-update (P1)

Verify existing updater end-to-end: signed releases, secure download,
validation, explicit install/restart, offline enterprise policy,
recovery/rollback and release channels.

**Acceptance:** Test signed update and failed-update recovery without
corrupting workspace state.

### OB-012 --- Multi-agent dashboard (P1)

Reported partial: individual timelines exist but consolidated progress
does not. Add parent-child agent tree, active tool, worktree, elapsed
time, state, cancellation and failure reason. Keep rendering
virtualized.

**Acceptance:** Two concurrent agents visible and independently
cancellable.

### OB-013 --- Playwright agent tools (P1)

Browser CDP and internal Playwright tests reportedly exist; agent-driven
test generation/recording incomplete. Add safe generation, execution,
screenshot and console collection in disposable projects.

**Acceptance:** Agent tests a local app without modifying production
code.

### OB-014 --- MCP catalog (P1)

Audit existing MCP manager. Add server list, capabilities, connection
state, permissions, logs, safe enable/disable and configuration. No
untrusted auto-install.

**Acceptance:** Authorized server can be configured and its tool invoked
with permission checks.

### OB-015 --- DAP/Test Explorer (P1)

Verify breakpoint support, variables, call stack, stepping, test
discovery, run history and coverage. Do not confuse LSP with debugging.

### OB-016 --- Safe project removal (P1)

Audit project registration removal separately from deleting
conversations or filesystem files. Test orphaned sessions, archive
semantics, worktrees and confirmation UX.

**Acceptance:** No unintended source-file or conversation loss.

### OB-017 --- macOS runtime (P1)

Windows-only verification does not establish macOS parity. Test
packaging, startup, native notifications, terminal, browser, MCP,
worktrees and LSP on macOS.

### OB-018 --- Approvals/checkpoints UX (P1)

Run disposable-workspace scenario: propose edit → review diff →
approve/reject → rollback → restart → verify persisted state.

### OB-019 --- Cross-tool security (P1)

Test prompt injection from tool output, secret redaction, symlinks,
traversal, command approvals, MCP permission escalation, browser
credential exposure and data transfer boundaries.

### OB-020 --- Native desktop automation (P2)

Optional Windows UI Automation and macOS Accessibility plugins; explicit
user permissions, audit logging and restricted app scope. Browser CDP is
not native desktop automation.

### OB-021 --- Enterprise integrations (P2)

Azure DevOps, Jira, Outlook and Teams require supported authentication
and organizational permission. Company SSO does not automatically grant
API access. Prefer read-only integration and do not bypass policy.

### OB-022 --- Notes, reminders, knowledge base and reporting (P2)

Inventory existing code; use common notifications and task services.
Keep distinct from core editor release blockers.

### OB-023 --- Competitor RAM benchmarking (P1)

Measure OpenBots, Codex desktop, Antigravity, VS Code and Cursor on same
Windows machine, repository and task, if available. Record versions, raw
data, repeats, median, p95 and peak. Do not invent figures or compare
incompatible workloads.

### OB-024 --- Backend executable naming (P1)

Audit why Windows process is still identified as `openbots-cli.exe`.
Verify packaging, protocols, paths, app IDs and user-visible branding
before any rename; avoid breaking startup or migrations.

## Implementation order

  ---------------------------------------------------------------------------
  Phase                   Work                    Exit gate
  ----------------------- ----------------------- ---------------------------
  0                       Preserve Git state and  SHA, branch, dirty files
                          baseline logs           and tests recorded

  1                       OB-003 + OB-001         Offline search suite passes

  2                       OB-002                  Headless and real splash
                                                  tests pass

  3                       OB-004 + OB-005         Correct memory accounting
                                                  and 4 GB benchmark

  4                       Read-only audits        Exact existing services and
                          OB-006/007/008          gaps identified

  5                       Implement confirmed     Resource/LSP/notification
                          foundation gaps         tests pass

  6                       OB-009/010              Unified tasks and
                                                  diagnostics functional

  7                       OB-011                  Signed update and recovery
                                                  tested

  8                       OB-012/013/014          Multi-agent, browser and
                                                  MCP workflows pass

  9                       OB-015 through OB-019,  Editor, security and
                          OB-023/024              release gates pass

  10                      OB-020 through OB-022   Optional integrations
                                                  authorized
  ---------------------------------------------------------------------------

## Required quality gates

For each change: 1. Record original Git SHA, branch and working tree. 2.
Preserve uncommitted work; no unrelated refactoring or deletions. 3.
Reproduce failure before fixing. 4. Make smallest scoped change. 5. Run
unit, integration, packaging and offline tests where applicable. 6.
Measure memory and responsiveness before/after. 7. Review diff for
credentials, network regressions and unwanted hosted openbots endpoints.
8. Record evidence, residual risks, and rollback plan.

## Codex prompt --- audit before changes

> In `D:\app\proj\openbots-dev`, conduct a READ-ONLY verification of
> OB-001 through OB-010. Inspect actual source files, preserve the
> current Git state, reproduce reported test failures in safe
> environments, reconcile RAM metrics, and inventory existing LSP,
> Notification, Task, Resource Governor and Diagnostics services. Do not
> modify production code, install dependencies, change branches, delete
> files or assume missing audit evidence means missing implementation.
> Return evidence, exact file paths, test commands, implementation
> dependencies, and approval-ready work packages.

## Evidence limitations

This plan is based on the two user-provided audit reports. It does not
constitute independent inspection of the Windows repository. Reported
passing tests and missing features must be verified against the current
commit. The memory report contains an arithmetic discrepancy. Estimated
effort should be refined after source inspection.

**Recommendation:** Resolve the reproducible P0 defects and establish
reliable 4 GB measurements first. Then audit shared platform services
before adding new implementations.
