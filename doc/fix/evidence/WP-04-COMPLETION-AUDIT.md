# WP-04 — Completion Audit

**Date:** 2026-10-28
**Branch / HEAD:** `main` / `2e70336` (WP-03 documentation and the whole WP-04 change set remain uncommitted)
**Status:** **PARTIAL** — the accounting contract, the providers, the capture and the panel are delivered and
green in their focused suites, and the reconciliation identity holds on generated and real trees. WP-04 cannot be
marked complete: one blocking defect keeps every live snapshot from reaching the panel, the overlap number has
never existed, no Electron-scope capture has been made, and the pressure states, counters and P3 policy that the
plan assigns to phases P2 and P3 do not exist.
**Scope:** read-only audit and documentation. No production code, test, fixture or configuration was changed; no
dependency, commit, push, reset, stash, clean or branch switch. The only writes are this record and the two
planning documents.

> **Update, later on 2026-10-28.** This audit's first recommendation was carried out: **WP-04-D1 is fixed and
> P2.03 re-verified** — the panel now shows 4 processes / 546.9 MiB, rows sum to the total, and an independent
> Windows read agrees within −0.52 % ([WP-04-D1.md](./WP-04-D1.md)). The re-run also exposed a defect this audit
> could not see while no snapshot was decodable: **WP-04-D2**, the live Bun-tree provider loading `bun:ffi` under
> Electron. **D2 is now fixed too:** the sidecar serves the process table, Electron main walks it from its own pid,
> and one walk supplies both the rows and the subtree aggregate — the panel reports 6 processes / 913.5 MiB /
> `Complete` and captures write a tree total and `overlapBytes` ([WP-04-D2.md](./WP-04-D2.md)). Three of this
> record's statements are therefore superseded — §5.1's "blocking" status for D1, the "live path unobservable"
> reading of P2.03, and "the overlap number does not exist" (it exists; it is a cross-check of row sources, not
> shared-page accounting) — and "no Electron-scope capture has been retained" (one is retained and validated, see
> [WP-04-D3.md](./WP-04-D3.md)) — while its verdict stands: WP-04 is still PARTIAL, and phases P2 (states/counters)
> and P3 are unchanged.

---

## 1. Method

1. Read the plan in full, including §14's acceptance criteria, §13's phases and §4–§12's requirements.
2. Read the master timeline, the queue entry and all eight WP-04 evidence records
   ([P1.01](./WP-04-P1-01.md) … [P1.05](./WP-04-P1-05.md), [P2.01](./WP-04-P2-01.md),
   [P2.02](./WP-04-P2-02.md), [P2.03](./WP-04-P2-03.md)).
3. Inspected the implementation on disk with `wc -l` and targeted reads: `memory.ts` (276), `memory-provider.ts`
   (320), `memory-report.ts` (209), `memory-manifest.ts` (217), `process-table.ts` (152), `core/src/memory/capture.ts`
   (400) + `capture-cli.ts` (255) + `script/capture-memory.ts` (11), `memory-live.ts` (131), `memory-page.tsx`
   (481), `memory-view.ts` (246).
4. Re-ran the three focused suites rather than trusting the recorded counts:

| Suite | Command | Result |
| --- | --- | --- |
| Schema (contract, providers, report) | `cd packages/schema && bun test test/memory{,.provider,.report}.test.ts` | **58 pass, 0 fail**, 242 assertions, 3 files |
| Core (capture, acceptance) | `cd packages/core && bun test test/memory-capture.test.ts test/memory-accounting-verification.test.ts` | **19 pass, 0 fail**, 692 assertions, 2 files |
| Panel (view, page, reader, live, infra) | `cd packages/gui-extensions && bun test --conditions=browser src/debug/memory` | **40 pass, 0 fail**, 147 assertions, 5 files |

**117 focused tests pass, 0 fail.** Nothing was added, edited or skipped to produce that number.

## 2. Deliverable status

| Deliverable | Recorded | Audit verdict | Basis |
| --- | --- | --- | --- |
| P1.01 accounting contract and reconciliation identity | COMPLETE | **VERIFIED COMPLETE** | `memory.ts` present; 19 contract tests pass; real captures reconcile |
| P1.02 measurement providers | COMPLETE | **COMPLETE, one contract defect** | providers and Windows walk present and passing; but the Electron identity producer emits a value its own contract rejects (D1) |
| P1.03 `memory.json` v2 + manifest | COMPLETE | **VERIFIED COMPLETE** | schemas, derivation, `verify`, canonical serialization; tests pass |
| P1.04 capture CLI and four artifacts | COMPLETE | **VERIFIED COMPLETE** | CLI present; real capture directories with `memory.json`, `manifest.json`, `memory-timeline.jsonl`, `summary.md` were validated by P1.05 |
| P1.05 accounting verification | COMPLETE (phase P1 open) | **VERIFIED COMPLETE with recorded gaps** | 0.00 % against an independent Windows measurement on a Bun tree; no tree total, no Electron scope |
| P2.01 live snapshot backend | COMPLETE | **IMPLEMENTED, RUNTIME FAILING** | the Ipc answers in 29 ms; its reply fails the output schema (D1) |
| P2.02 read-only panel | COMPLETE | **IMPLEMENTED, RUNTIME PARTIAL** | renders, states and themes verified live; no measurement has ever been displayed |
| P2.03 integration verification | BLOCKED | **AGREED BLOCKED**; re-verified later on 2026-10-28 | five of eight runtime checks passed; the two data checks were blocked by D1, which is now fixed and re-run ([WP-04-D1.md](./WP-04-D1.md)) |
| P2.04 completion audit | — | **COMPLETE (this record)** | documentation only |

## 3. Implemented vs tested vs runtime-verified vs hardware-validated

This is the distinction the plan's "definition of done" turns on, so it is stated per capability rather than per
task.

| Capability | Implemented | Focused tests | Runtime-verified | Hardware (4 GB) |
| --- | --- | --- | --- | --- |
| Row model, identity `(pid, startTime)`, `reconcile()`, tri-state completeness | ✅ | ✅ 19 | ✅ real captures | ❌ |
| Bun self row (`process.memoryUsage().rss`) | ✅ | ✅ | ✅ real capture, 56.4 MiB self row | ❌ |
| Windows process-table walk (Toolhelp32 + psapi, creation-time validation) | ✅ | ✅ | ✅ real captures, 3 runs at 0.00 % | ❌ |
| Electron `getAppMetrics()` rows | ✅ | ✅ | **❌** — rejected by the contract (D1) | ❌ |
| Tree total / `overlapBytes` | **❌ never computed** | ✅ null-case only | ❌ | ❌ |
| `memory.json` v2 + `verify` + canonical serialization | ✅ | ✅ 15 | ✅ validated from disk | ❌ |
| Capture manifest (complete/partial/failed, provider status) | ✅ | ✅ | ✅ | ❌ |
| Capture CLI: sampling, timeout, SIGINT path, 4 artifacts, unique dir | ✅ | ✅ 12 | ✅ real runs incl. `--timeout`, missing pid, `--max-samples` | ❌ |
| Live Ipc `debug.memory` (on-demand, single-flight, 250 ms deadline) | ✅ | ✅ 9 | **❌** payload rejected; timing observed (29 ms) | ❌ |
| `Settings → Memory` page (table, families, warnings, Refresh, states) | ✅ | ✅ 20 | **PARTIAL** — renders, loading/error/themes/unmount verified; **no data** | ❌ |
| Pressure states + hysteresis + logging | **❌** | ❌ | ❌ | ❌ |
| Counters ring buffer (§11) | **❌** | ❌ | ❌ | ❌ |
| Admission, reservations, eviction, output budgets, build cancellation (P3) | **❌** (out of scope, approval-gated) | ❌ | ❌ | ❌ |
| 4 GB validation (P4 / WP-05) | **❌** | ❌ | ❌ | **❌** |

## 4. Acceptance criteria (§14)

| # | Criterion | Phase | Verdict | Reason |
| --- | --- | --- | --- | --- |
| 1 | `total == Σ rows` exactly, including a process exiting mid-capture | P1 | **MET** | Seeded property over 60 generated trees; mid-capture exit scenario; real captures agree |
| 2 | `overlap` and `unmeasured` present whenever non-empty, no row silently dropped | P1 | **PARTIAL** | `unmeasured` is always reported and rows are never dropped; `overlapBytes` can never be non-empty because no capture computes a tree total (`tree` is `null` by construction) |
| 3 | A capture lists main, GPU, renderers, server and `rg` children, within 2 % of an independent tree walk | P1 | **PARTIAL** | Server and children proven at 0.00 % on three runs; **no Electron rows were ever captured** and no `rg` child existed; the 2 % comparison was never made against a tree total |
| 4 | Every provider failing yields `Unknown`, editable UI, working search | P1/P2 | **PARTIAL** | The P1 half is tested and observed (`unknown`, zero counted rows, every provider `unmeasured`). The panel has a tested unavailable/empty state, but the all-provider-failure case was never driven in the running app, and "editable UI, working search" under that failure has no evidence |
| 5 | Live panel total equals the capture total for the same instant (±1 sample) | P2 | **UNMET** | The panel has never displayed a total (D1); no test compares a live snapshot to a capture |
| 6 | States transition with hysteresis and are logged; no oscillation during a 100 k build | P2 | **UNMET** | No state machine, no hysteresis, no logging, no counters |
| 7 | A cancelled build leaves no `rg` child and the previous index serving | P3 | **OUT OF DELIVERED SCOPE** | P3 is approval-gated and is WP-07's boundary; no code exists and none was authorised |
| 8 | Eviction drops an idle index, next query rebuilds, RSS returns after a labelled GC | P3 | **OUT OF DELIVERED SCOPE** | as above |
| 9 | Output budgets truncate and report truncation | P3 | **OUT OF DELIVERED SCOPE** | as above |
| 10 | Admission refuses/queues with a reason and releases every reservation | P3 | **OUT OF DELIVERED SCOPE** | as above |
| 11 | Thresholds and budget rows signed off, measured vs assumed labelled | P4 | **UNMET** | D-07 is not approved and no 4 GB run exists; the plan's budget table does label its assumed rows |

Within the phases this work package actually implemented (P1 and P2), the tally is **1 met, 3 partial, 2 unmet**.
The four P3 criteria are correctly unimplemented, and criterion 11 belongs to WP-05.

## 5. Findings

### 5.1 WP-04-D1 — blocking: the Electron identity violates its own contract

`electronRows` copies Electron's `ProcessMetric.creationTime` straight into `Memory.ProcessIdentity.startTime`,
which `Memory.Timestamp` constrains to `Schema.Int`. Electron returns fractional milliseconds — measured on the
app's own Electron 44.9.1: `1793173555535.249`. Every live snapshot therefore fails the `debug.memory` output
schema (`Expected an integer at ["rows"][0]["identity"]["startTime"]`) and the panel shows the error instead of a
measurement. The main process logs nothing: collection succeeds and only the decode fails.

Why no test caught it: every fixture in `packages/schema/test/memory-provider.test.ts` passes an integer
`creationTime`. Full details, probe output and screenshots: [WP-04-P2-03.md](./WP-04-P2-03.md) §4.

Second-order effect found by inspection, not yet observed: `MemoryReport.serialize` decodes the report before
writing, so an `--electron-metrics` capture would now **throw** rather than emit invalid JSON. The `--pid` /
process-table capture path is unaffected because the Windows walk already rounds `FILETIME / 10_000n`.

### 5.2 WP-04-U1 — cosmetic: "Measuring…" survives a failed first read

With no previous reading, a failed snapshot still prints `Measuring…` in the summary line and in the `Status` stat.
The error line is honest; the two labels are not. Reachable today because of D1.

### 5.3 Gaps recorded by the earlier tasks, still open

1. **No tree total anywhere.** `overlapBytes` and `treeConsistent` are `null` in every capture and every live
   snapshot; `capture.ts` never calls a tree measurement. Criteria 2 and 3 stay partial until a tree-walk provider
   is wired into both paths.
2. **No Electron-scope capture.** `--electron-metrics` and `--pid` exist and are unit-tested, but no artifact
   containing Electron rows exists — and today that path would fail (D1).
3. **Pressure states, hysteresis, logging and counters do not exist** (plan §6, §11).
4. **Two `memory.json` shapes coexist.** The pre-existing debug capture in
   `packages/gui-extensions/src/debug/main.ts` still writes its own `memory.json` without version, rows or totals,
   while the CLI writes `memory.json` v2. P1.04 recorded the untouched legacy path as deliberate; a reader or
   script that opens "memory.json" cannot tell which format it has without inspecting it. This is a documentation
   and tooling hazard, not a defect in the new path.

### 5.4 Deviations from the plan's wording (authorised by the task that delivered them)

| Plan wording | Delivered | Consequence |
| --- | --- | --- |
| §11: a **Processes panel in the debug bar** | A `SettingsPage` (`Settings → Memory`) | Better fit for a read-only table; the debug bar still shows only its heap gauge. Not a plan violation to fix, but the plan's §11 row is now stale |
| §4.3: **2 s live cadence** | On-demand only (mount + Refresh), no timer | Deliberate: every task forbade background polling. Criterion 5's "±1 sample" comparison therefore has no cadence to compare against and needs re-specification |
| §11: `memory.json` gains `state` and `budget` | Not present | Correct: `state` needs thresholds that are not signed off, `budget` is P3 policy |
| §11: counters ring buffer exported in captures | Absent | Part of the missing state/counter work |

### 5.5 Documentation drift

[PLANNING-QUEUE.md](../planning/PLANNING-QUEUE.md) still describes WP-04 as **"PLAN READY (review)"** and
"planned — awaiting review" (§2 `WP-04`), which has been wrong since P1.01 landed. The master timeline and the plan
are current. The queue was left untouched because this task's authorisation covers the timeline (and the plan, as
its status page); the correction is one line whenever the queue is next edited.

## 6. Remaining scope

### Completed

Accounting contract and reconciliation identity; Bun self row; Windows process-table provider with creation-time
identity and dedupe; Electron row mapping (shape handling) with one contract defect; `memory.json` v2 + `verify` +
canonical serialization; capture manifest with derived completeness; on-demand capture CLI writing four artifacts;
read-only `debug.memory` Ipc with single-flight and a 250 ms deadline; the `Settings → Memory` page with table,
families, warnings, states and theming; 117 focused tests; eight evidence records plus this audit.

### Incomplete (WP-04's own scope)

| Item | Blocks |
| --- | --- |
| Fix D1 (round `creationTime`, add a fractional fixture) | Criteria 3, 4, 5; P2.03 |
| A tree-walk provider wired into captures **and** the live snapshot, so `overlapBytes` is a number | Criteria 2, 3 |
| One Electron-scope capture, after D1 | Criterion 3 |
| Live-versus-capture equality check (needs re-specification without a 2 s cadence) | Criterion 5 |
| Pressure state, hysteresis, logging, counters | Criterion 6 |
| UI copy fix for U1 | (quality, not a criterion) |

### Blocked

Everything that follows D1 is blocked in the running app, and P2.03 stays blocked until it is fixed. WP-04's
criterion 11 (P4 sign-off) is blocked on hardware and D-07.

### Belongs to WP-05, not WP-04

The 4 GB matrix, real paging and memory-compression behaviour, shared-GPU interaction, usability thresholds and
D-07 sign-off, plus the still-unmeasured Electron, agent, browser and LSP figures. WP-04 supplies the method and
the budget rows; it must not publish a 4 GB claim.

### Belongs to WP-07, not WP-04

P3 in full: admission, reservations, eviction, output budgets, build cancellation, concurrency bounds and any
enforcement. WP-04 stops at signals; `packages/core/src/resource/` does not exist and `SessionRunCoordinator` still
has no global bound.

### Missing evidence

1. Any capture containing Electron main/GPU/renderer rows.
2. Any `overlapBytes` / `treeFootprintBytes` value in any artifact or live snapshot.
3. A live-panel-versus-capture reconciliation at the same instant.
4. Runtime numbers from the panel itself (row count, total, duration, unsupported metrics) — blocked by D1.
5. A real `rg`, shell or MCP child row inside a capture (P1.05 recorded that none existed during its runs).
6. The all-providers-failed case driven in the running application, including "editable UI, working search".
7. Pressure-state, hysteresis and counter evidence (nothing to evidence).
8. Any packaged-build measurement: all runtime verification used the dev build (`2.1.4`, unpackaged).
9. Any 4 GB measurement (WP-05).
10. **No retained capture artifact.** `find doc -name memory.json` returns nothing: P1.05 deleted every generated
    capture directory after use, so the plan's artifact claims are evidenced by recorded numbers only, not by a
    stored `memory.json` a reader can open and validate. WP-03 stored its raw output under `doc/fix/baseline/`;
    WP-04 has no equivalent.

## 7. Readiness

**WP-05 — NOT READY.** Hardware and D-07 are still missing, which is the recorded blocker. Beyond that, WP-05
would consume an Electron-scope capture and a tree-overlap number that do not exist, and the live panel cannot
produce a comparable figure until D1 is fixed.

**WP-07 — NOT READY.** The plan specifies its inputs (§6 pressure ladder, §7 admission, §8 cancellation levers,
§9 eviction and budgets), but none of the signals exist as code: no states, no counters, no reservations, no
cancellation handle, no eviction. WP-07 also needs its own policy approval before implementation.

## 8. Verdict

- **WP-04 P1: COMPLETE** as delivered, with two criteria recorded as partial (overlap number, Electron-scope
  capture) — the same verdict P1.05 recorded, re-verified here.
- **WP-04 P2: INCOMPLETE.** Backend and panel exist and their focused suites pass, but the live path is rejected
  by its own contract (D1), the integration verification is blocked, and the pressure states and counters that the
  plan assigns to P2 do not exist.
- **WP-04 overall: IN PROGRESS**, not complete and not hardware-validated.

The smallest eligible next task is the D1 fix: round Electron's fractional `creationTime` in `electronRows` and add
the fractional-`creationTime` fixture that would have caught it, then re-run P2.03. It is a one-line production
change plus one test case, it unblocks criterion 4's runtime half, criterion 5 and P2.03, and it is required before
any tree-total work can be observed end to end.

Rollback: delete this record and revert the WP-04 status lines in the timeline and plan. No code was touched.
