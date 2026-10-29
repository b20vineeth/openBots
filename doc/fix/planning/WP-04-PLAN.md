# WP-04 — Memory accounting (plan)

**Date:** 2026-10-27
**Branch:** `main` · **HEAD:** `d158a4b02b49d0d9b9395e786af938fd24a40a1a`
**Status:** **P0 COMPLETE — plan accepted into implementation. P1.01–P1.05 COMPLETE; P2.01–P2.03 COMPLETE (P2.03 re-verified after the WP-04-D1 fix); P2.04 audit PARTIAL (1 met / 3 partial / 2 unmet in P1–P2); P2.05 pending; D1/D2 fixed and runtime-verified (the live panel measures the whole app tree) and D3 retains the first validated Electron capture; phases P1 and P2 not yet closed** — the accounting
contract and reconciliation identity are implemented in [`packages/schema/src/memory.ts`](../../../packages/schema/src/memory.ts)
with 19 focused tests ([WP-04-P1-01.md](../evidence/WP-04-P1-01.md)), the read-only measurement providers
behind it in [`packages/schema/src/memory-provider.ts`](../../../packages/schema/src/memory-provider.ts) plus
the Windows walk in [`packages/util/src/process-table.ts`](../../../packages/util/src/process-table.ts) with 19
more ([WP-04-P1-02.md](../evidence/WP-04-P1-02.md)), and the versioned `memory.json` v2 artifact and capture
manifest in [`packages/schema/src/memory-report.ts`](../../../packages/schema/src/memory-report.ts) and
[`memory-manifest.ts`](../../../packages/schema/src/memory-manifest.ts) with 15 more
([WP-04-P1-03.md](../evidence/WP-04-P1-03.md)), and the on-demand capture CLI in
[`packages/core/src/memory/`](../../../packages/core/src/memory/capture.ts) writes all four artifacts with 12
more ([WP-04-P1-04.md](../evidence/WP-04-P1-04.md)), and P1.05 verifies the identity over generated trees and a real
tree at 0.00 % against an independent Windows measurement ([WP-04-P1-05.md](../evidence/WP-04-P1-05.md)).
**P2.01 (live snapshot backend) is COMPLETE** ([WP-04-P2-01.md](../evidence/WP-04-P2-01.md)) and **P2.02 (the
read-only panel, delivered as Settings → Memory) is COMPLETE** ([WP-04-P2-02.md](../evidence/WP-04-P2-02.md)).
**P2.03 then ran the feature in the running app and blocked it**: the page loaded, both themes rendered, one request
was made per mount (36 ms) and per Refresh (29 ms), nothing polled and unmount was clean, but every live snapshot
was rejected by the Ipc's own output schema — `rows[0].identity.startTime` was not an integer, because Electron's
`creationTime` is fractional (`1793173555535.249` on Electron 44.9.1) and `Memory.Timestamp` is `Schema.Int`
([WP-04-P2-03.md](../evidence/WP-04-P2-03.md)). **That defect (WP-04-D1) is fixed and re-verified**: `electronRows`
truncates the value into the identity, three regression tests pin it, and the re-run shows 4 processes at
546.9 MiB, an 18 ms Refresh, rows summing to the total, an independent Windows read within −0.52 %, both themes
and no polling ([WP-04-D1.md](../evidence/WP-04-D1.md)). **The same run exposed WP-04-D2:** the live snapshot's
`server.processTree` provider could not load `bun:ffi` under Electron, so the panel measured Electron's own
processes only and reported the server tree as unmeasured — accurate, but not the whole application. **D2 is fixed:**
Electron main reads the table from the sidecar and walks it rooted at its own pid, one walk yields both the rows and
the subtree aggregate, and the panel now reports 6 processes / 913.5 MiB / `Complete` while captures write
`treeFootprintBytes == totalAccountedBytes` ([WP-04-D2.md](../evidence/WP-04-D2.md)). `overlapBytes` is a cross-check
of the row sources, not a shared-page measurement: Windows exposes no tree-level aggregate.
**P2.04 then audited the package against §14 below** and kept it PARTIAL: of the six criteria its implemented
phases own, one is met, three are partial and two are unmet; §14's four P3 criteria are unimplemented by design
(WP-07's boundary) and criterion 11 belongs to WP-05
([WP-04-COMPLETION-AUDIT.md](../evidence/WP-04-COMPLETION-AUDIT.md)).
Phase P1's acceptance items 2–3 stay partly met because a capture computes no tree total (`overlapBytes` is
always `null`) and no Electron-scope capture was made; phase P2's items 5–6 stay unmet because the pressure
state machine with hysteresis and the counters do not exist. All of that is recorded, not claimed; P3 remains
gated on approval and is WP-07's boundary. **P2.05.01 then delivered the pressure design** as
[WP-04-P2-05-PLAN.md](./WP-04-P2-05-PLAN.md): five states (`normal`/`elevated`/`high`/`critical`/`unknown`), §6's
60/80/92 % entry with 55/75/85 % exits and 15/15/30 s dwell, immediate rising with recomputed descent, `unknown`
for any non-classifiable measurement, a derived budget that reproduces §10's 2 696 MiB at 4 GB, and a bounded
64-transition counter ring. Its thresholds are **proposals** and ten decisions (**AD-1…AD-10**) are open, so
**P2.05 is BLOCKED pending approval** and no state is computed anywhere. Nothing here authorises a memory limit,
admission rule or enforcement.
**Canonical scope:** [PLANNING-QUEUE.md](./PLANNING-QUEUE.md) §2 `WP-04`; [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) WP-04; issues OB-004, OB-005, OB-006 in [TRACEABILITY-MATRIX.md](./TRACEABILITY-MATRIX.md).
**Evidence base:** [WP-02-R16.md](../evidence/WP-02-R16.md) and its raw data [WP-02-R16-raw.json](../evidence/WP-02-R16-raw.json).

> **What this plan is for.** WP-04's canonical objective is a measurement method plus a process table
> whose displayed total reconciles with its rows, so no unverifiable memory claim reaches release notes.
> The accounting contract below is also the input WP-07 (resource governor) needs for admission and
> pressure policy. WP-04 defines and measures; **WP-07 enforces**. Designing the thresholds here does not
> authorise enforcing them.

---

## 1. Evidence status

| Item | Status | Note |
| --- | --- | --- |
| R16 search-index measurements | **VERIFIED** | Re-read from `WP-02-R16-raw.json`: 48 runs, 8,956 tree ticks, Bun 1.4.4, host 15.7 GiB. Numbers below are reproduced from that file, not recalled. |
| 4 GB hardware behaviour | **NOT MEASURED** | No run on a 4 GB machine; no memory pressure, paging or OOM was exercised. |
| Electron, agent and LSP memory | **NOT MEASURED** | R16 measured the Bun search graph only. The rows marked *assumed* in §10 are planning inputs, not findings. |
| Existing instrumentation | **VERIFIED** | `packages/gui-extensions/src/debug/{memory-infra.ts,main.ts,server-heap.ts,bar.tsx}` read on disk; see §3. |

Measured anchors used throughout (MiB, median of runs unless stated):

| ID | Scenario | Baseline RSS | Peak RSS | Peak heap | Post-cleanup (no GC) | Duration |
| --- | --- | --- | --- | --- | --- | --- |
| M01 | server graph built, no search | 160.1 | 163.7 | 43.2 | 147.2 | — |
| M04 | 10 000-file VCS index | 160.6 | 203.5 | 58.7 | 173.1 | 465 ms |
| M04b | 100 000-entry cap path | 160.6 | **391.0** (max 400.2) | 178.0 | 323.4 | 3.4 s |
| M09b | index build interrupted, 100 000 entries | 158.7 | **401.3** | 184.6 | 345.6 | 2.4 s |
| M11 | 100 000 grep matches returned | 159.8 | **299.8** | 116.5 | 216.1 | 1.7 s |
| M12b-gc | 100 000 index released, then GC (diagnostic) | 163.6 | 382.1 | 183.2 | **156.6** | 3.2 s |

Derived cost (medians, recomputed from the raw file for this plan): **≈2.3 KiB of RSS and ≈1.4 KiB of
reported heap per indexed path** (2.0–2.5 KiB across runs), a **140 MiB RSS rise** for a 100 000-match
grep including a **33.6 MiB** `rg` child, and cancellation churn of **≈0.16 MiB of garbage per
cancellation (+3.1 MiB over 20)** with **~2.4 MiB residual after GC** and zero surviving children.

---

## 2. Objective and scope

### 2.1 In scope

1. One accounting contract (terms, sources, units, identity) used by every later number.
2. A measurement method that works on this host and degrades honestly where it does not.
3. A **reconciling** process table: `total == Σ rows` by construction, with overlap and stale rows shown
   rather than hidden (OB-004).
4. The pressure states, admission inputs, cost reservations, eviction rules and output budgets that
   WP-07 will consume — **specified here, not implemented**.
5. A validation plan split into what runs on this 16 GB host and what needs a real 4 GB machine.

### 2.2 Out of scope

- Enforcing limits, queueing work, or changing `SessionRunCoordinator` semantics (WP-07).
- Any 4 GB compatibility statement (WP-05).
- Changing the 100 000-entry search cap before WP-05 data exists (Q5 stays open).
- Rewriting the existing debug extension or heap-capture flow.

---

## 3. What exists today

| Component | Path | What it does | Gap for WP-04 |
| --- | --- | --- | --- |
| Chromium memory summary | [`packages/gui-extensions/src/debug/memory-infra.ts`](../../../packages/gui-extensions/src/debug/memory-infra.ts) | Parses a `memory-infra` trace into per-process `privateFootprint`/`resident` plus allocator detail | Per-process only, on demand, no total, no reconciliation |
| Capture flow | [`packages/gui-extensions/src/debug/main.ts`](../../../packages/gui-extensions/src/debug/main.ts) | Writes `memory.json` (`native`, `server`, `pages`), `memory-infra.json`, heap snapshots, `manifest.json` | Manual diagnostic capture, not a live table; `memory.json` has **no `total` and no row identity** |
| Server heap | [`packages/gui-extensions/src/debug/server-heap.ts`](../../../packages/gui-extensions/src/debug/server-heap.ts) | Asks the sidecar for a heap dump and its `process.memoryUsage()` | Only during capture; no continuous sampling, no child processes |
| Debug bar | [`packages/gui-extensions/src/debug/bar.tsx`](../../../packages/gui-extensions/src/debug/bar.tsx) | Renderer JS-heap gauge, FPS, provider metrics | Shows one heap ratio, not a process table |
| Provider metrics | `debug/metrics.ts` | Tokens/s, TTFT (despite the file name, **not** memory) | n/a |
| Session concurrency | [`packages/core/src/session/run-coordinator.ts`](../../../packages/core/src/session/run-coordinator.ts) | Per-session serialization, different sessions concurrent | No global bound — WP-07's input |
| Search index | [`packages/core/src/filesystem/search.ts`](../../../packages/core/src/filesystem/search.ts#L71) | Per-location fuzzy index, 10 s refresh; VCS (non-home) locations index with `limit: Number.MAX_SAFE_INTEGER`, others 100 000 (line 71) | No accounting hook, no eviction, no build cancellation |

**There is no resource governor in this repository.** Nothing in this plan overwrites existing
functionality; it adds the measurement contract and the signals the governor will read.

---

## 4. Accounting model

### 4.1 Terms (fixed once, reused by WP-05/WP-07/WP-18)

| Term | Definition | Unit |
| --- | --- | --- |
| **Row** | One measurable member of the application: a process, or a reservation for a bounded transient cost | — |
| **Footprint (row)** | The OS resident set of that process (`WorkingSetSize` / Electron `workingSetSize`), the metric a memory governor must use because released memory stays resident until a GC (M12b-gc: 323 MiB before, 156.6 MiB after) | bytes, shown MiB |
| **Private (row)** | Committed private bytes (`PrivatePageCount`, Electron `privateBytes`) | bytes, shown MiB |
| **Σrows** | Arithmetic sum of row footprints at one snapshot instant | bytes |
| **Tree** | One OS walk of the application's process tree (root + descendants) at the same instant | bytes |
| **Overlap** | `Σrows − Tree`: shared pages counted once per row but once in the tree. Displayed, never hidden | bytes |
| **App total** | The reported, reconcilable figure: `Σrows` (never a figure from a different instant) | bytes |
| **Budget (M_app)** | The portion of physical RAM the application may occupy; a policy input, not a measurement | bytes |
| **Reservation** | Declared peak a gated operation may add, held for the operation's lifetime | bytes |
| **State** | `Unknown` / `Normal` / `Elevated` / `Pressure` / `Critical` (§6) | — |

Rounding: telemetry is stored in **bytes**; every human-facing figure is MiB to one decimal. Percentages
are computed from bytes, never from rounded MiB, so totals cannot drift by rounding.

### 4.2 The reconciliation identity (OB-004)

For snapshot `s`:

1. `s.rows[]` each carry `pid?`, `kind`, `source`, `measuredAt`, `footprintBytes`, `privateBytes?`.
2. `s.total = Σ rows[i].footprintBytes` — **computed from the same rows**, not from a second measurement.
3. `s.tree = { footprintBytes, measuredAt, source }` — an independent cross-check.
4. `s.overlap = s.total − s.tree.footprintBytes` (may be negative only if a process exited between
   measurements; then the snapshot is marked `inconsistent` and the UI says so).
5. `s.stale = Σ rows excluded` because `|measuredAt − s.at| > 500 ms`; excluded rows are listed, not
   silently dropped, and `s.total` is labelled "partial" while any exist.
6. `s.unmeasured[]` names subsystems that report nothing (`lsp`, `browser`, `agent`, …), so an empty row
   is never read as zero usage.

The UI shows **App total**, **Rows**, **Shared / overlap** and **Unmeasured** as four explicit lines. A
row-level table without that header is not a valid WP-04 deliverable.

### 4.3 Measurement sources

| Source | Covers | Mechanism | Cadence |
| --- | --- | --- | --- |
| `electron-metrics` | main, GPU, utility, renderer, WebContentsView processes | `app.getAppMetrics()` (`workingSetSize`, `privateBytes`, `peakWorkingSetSize`) | 2 s live, 1 Hz capture |
| `server-self` | Bun server process | `process.memoryUsage()` reported over the existing debug route | 2 s live |
| `server-tree` | `rg` children, shells, MCP children under the server | Toolhelp32 + `GetProcessMemoryInfo` walk from the server pid, validated by creation time (Windows); provider abstraction elsewhere | 2 s live, 25 ms in captures |
| `electron-tree` | same walk from the Electron main pid | as above | 2 s live |
| `reservation` | declared peaks of in-flight gated work | accounting, not measurement | event-driven |
| `unsupported` | platforms without a provider | explicit row; state becomes `Unknown` | — |

**Why two tree walks and not one:** Electron main and the Bun server are separate trees from the OS's
point of view unless Electron spawned the sidecar. Each reporter owns its own subtree, so a missing
report degrades one subtree rather than the whole table. Both walks use the R16 lesson: **reject a
descendant whose creation time predates the root**, because Windows keeps dead parents' PIDs and recycles
them (R16 §7 — this produced phantom 110 MiB `claude.exe` rows before the filter).

### 4.4 Sampling cost

R16 measured the tree walk at ~8 ms per snapshot for ~390 processes. At a 2 s cadence that is 0.4 % of one
core; at 25 ms (capture only) it is ~30 % of one core and is why captures are explicit. `process.memoryUsage()`
is microseconds. The live sampler must be non-blocking and must never be on a search's critical path.

---

## 5. Component accounting

| Row kind | Owner | Measured? | Notes |
| --- | --- | --- | --- |
| `electron.main` | Electron main | yes (`app.getAppMetrics`) | |
| `electron.gpu` | Electron | yes | shares GPU memory with the OS on UMA machines; footprint is not VRAM |
| `electron.utility` (n per process type) | Electron | yes | |
| `electron.renderer` (per window) | Electron | yes | includes the app UI |
| `browser.view` (per WebContentsView) | Electron (WP-25) | yes | if WP-25 pools one view, expect one row |
| `server.bun` | Bun sidecar | yes (`process.memoryUsage().rss`) | baseline 160.1 MiB with the search graph built (M01) |
| `server.ripgrep` | Bun sidecar | yes (tree walk), else reservation | 2.6–8.4 MiB listing, 33.6 MiB large grep |
| `server.shell` / `pty` | Bun sidecar | yes (tree walk) | shells + `conhost.exe` on Windows |
| `server.mcp` | Bun sidecar | yes (tree walk) | MCP child processes |
| `server.index` | Bun sidecar | **reservation** | 2.3 KiB RSS per indexed path; not a process |
| `lsp.server` | future WP-22 | no | unmeasured; must appear as `unmeasured` until then |
| `agent.session` | Bun sidecar | **reservation** | streaming buffers and tool output; unmeasured |

The index is deliberately accounted as a **reservation owned by the server row**, not a separate process,
because it lives in the server's heap. Double counting it as a row and as part of `server.bun` would break
the identity; the plan is that `server.bun` is measured and the index appears as an attributed breakdown
(`server.index`), with `server.bun.other = measured − attributed` and never a second total.

---

## 6. Pressure states and thresholds

State is computed from the **measured application footprint** (`max(Σrows, tree)` at the last snapshot)
against `M_app`, with hysteresis so a state cannot flap:

| State | Trigger | Recovery | Intended actions (WP-07 enforces) |
| --- | --- | --- | --- |
| `Unknown` | no valid snapshot for > 10 s, or every provider unsupported | a valid snapshot | counts-only behaviour (§12); banner "memory reporting unavailable" |
| `Normal` | < 60 % of `M_app` | — | full concurrency; index cap as configured |
| `Elevated` | ≥ 60 % | < 55 % for 15 s | one global index build; grep result cap 50 k; no new browser view beyond the pooled one; suggest closing panels (never force) |
| `Pressure` | ≥ 80 % | < 75 % for 15 s | no new index builds (serve the existing index); evict indexes idle > 5 min; grep cap 20 k; refuse new browser views; queue new sessions (WP-07) |
| `Critical` | ≥ 92 % | < 85 % for 30 s | cancel in-flight index builds; truncate answer buffers already collected; refuse new sessions/views; persistent banner with the largest rows |

Rules:

- **Hysteresis is required.** A search build legitimately moves footprint by 230 MiB on a 4 GB profile;
  without the recovery bands the app would oscillate between states during normal work.
- **Rising is immediate, falling is delayed.** Entering a worse state takes effect on the sample that
  crosses the line; leaving it needs the dwell time.
- **No state may fail a read-only search that fits the existing index.** Pressure stops *new builds* and
  *new heavy work*, not queries against memory already spent.
- **Thresholds are policy, not measurements.** The percentages are a proposal for decision D-07; nothing
  here is a 4 GB compatibility claim.

---

## 7. Admission control (RSS-based)

### 7.1 Reservation model

Each gated operation declares an estimate before it starts and releases it on scope close. Two classes
are gated differently, because refusing a query the user already started costs more than the bytes it
saves:

```
admit-build(estimate) =                       # index builds, browser views, sessions
  Unknown        → count limits only (§12)
  otherwise      → footprint + held + estimate × safety(state) ≤ M_app × ceiling(state)

admit-bounded(estimate) =                     # grep / find
  always allowed; the state chooses the output cap (§9.3)
```

| State | Build ceiling on `M_app` | Bounded queries |
| --- | --- | --- |
| `Normal` | 100 % | allowed, 100 k cap |
| `Elevated` | 85 % | allowed, 50 k cap |
| `Pressure` | 0 % (serve the existing index) | allowed, 20 k cap |
| `Critical` | 0 % | allowed, 20 k cap, truncated |

The ceiling must always sit **above** the state's own trigger, otherwise the work the state still permits
would be refused by the arithmetic. This is why builds have their own ceiling and `Pressure`/`Critical`
refuse builds outright instead of relying on a percentage that a measured build peak could straddle.

Estimates come from measured peaks, rounded up; `safety` is 1.25 at `Normal` (headroom for a cold
runtime) and 1.0 otherwise, so the gate tightens rather than loosens under pressure.

| Operation | Reservation | Basis |
| --- | --- | --- |
| index build ≤ 1 000 paths | 16 MiB | M03 +8.0 MiB measured, 2× |
| index build ≤ 10 000 paths | 64 MiB | M04 +42.9 MiB, 1.5× |
| index build ≤ 100 000 paths | 280 MiB | M04b +230.4 MiB (worst run +239.6), 1.17×; covers M09b's +242.6 |
| grep ≤ 1 000 matches | 16 MiB | M11 bounded path (+9.7 MiB) |
| grep 100 000 matches | 144 MiB | M11 +140 MiB RSS: ~72 MiB heap for the matches plus the 33.6 MiB child |
| one browser view | 200 MiB | **assumed**, to be replaced by WP-05 data |
| one agent session | 150 MiB | **assumed** |

### 7.2 Concurrency limits for expensive operations

| Class | Normal | Elevated | Pressure | Critical |
| --- | --- | --- | --- | --- |
| Index builds (global) | 2 | 1 | 0 (serve stale) | 0 |
| Index builds (per location) | 1 | 1 | 0 | 0 |
| `grep` / `find` in flight | 4 | 4 | 2 | 1 |
| Browser views | 1 (pooled) | 1 | 1 existing only | 1 existing only |
| Sessions (WP-07 owns) | as today | as today | queued | refused |
| MCP calls | existing local limits | existing | existing | existing |

Two concurrent `find` calls on the same location already coalesce into **one** build (M08: peak 205.9 MiB
with a single `rg` child), so the global build bound is about *different* locations, where each build can
add its own ~230 MiB at the cap.

Admission failure must be **queued or refused with a reason**, never silently dropped, and must never be
retried automatically more than the existing prompt/admission path allows.

---

## 8. Cancellation and cleanup contract

Today, interrupting a caller does **not** stop a first-time index build: the scan is forked into the
service scope (M09b — the build completed and peaked at 401.3 MiB after the caller was gone). WP-04 needs
the contract; WP-07 needs the lever.

| Requirement | Detail |
| --- | --- |
| Cancel a build | `FileSystemSearch` exposes a per-location handle (`cancelBuild`, `evict`) that interrupts the scan fiber, not only the caller |
| Child termination | Interruption must close the scoped spawn, so no `rg` survives (already proven by R09; re-asserted in the WP-04 validation matrix) |
| Keep the old index | A cancelled rebuild leaves the previous index serving queries; a cancelled **first** build leaves `initialized = false` so the next query rebuilds |
| Release buffers | Collected result arrays are dropped on cancel; large-match buffers are bounded by `limit` before decode where possible |
| No creep | 20 cancellations must not leave monotonic growth after a labelled GC (R16 M09: +3.1 MiB across 20 cancellations; M09-gc: 44.0 MiB residual against a 41.6 MiB baseline) |
| Idempotent release | Every reservation released on scope close, including interruption and failure |

---

## 9. Index cache, eviction and output budgets

### 9.1 Index cache

- One index per location, memory-only, keyed by location id.
- Entry cap by tier and state (below). VCS locations are unbounded **today** (`search.ts:71` passes
  `Number.MAX_SAFE_INTEGER`), which is the largest measured risk (§10) — changing it is decision
  D-WP04-3, not part of this plan's implementation.
- Eviction candidates: indexes whose location has had no query for ≥ 5 min, evicted lowest-recent-use first.
- Eviction triggers: `Pressure` or `Critical`, or total attributed index bytes above its reservation.
- Eviction is safe and cheap to undo: rebuild costs 465 ms at 10 k and 3.4 s at 100 k (measured).
- Eviction must not fight the 10 s refresh: an evicted location is marked cold and refreshes only on the
  next query.
- Eviction frees heap, not necessarily RSS; a labelled GC diagnostic may be run in captures, and the
  production policy must **not** force GC (open decision D-WP04-2).

### 9.2 Entry cap proposal

| Tier | Non-VCS cap | VCS cap | State |
| --- | --- | --- | --- |
| ≤ 8 GB (provisional 4 GB profile) | 100 000 (today) | **100 000 (proposed)** | needs D-WP04-3 + a VCS-path measurement at the cap |
| > 8 GB | 100 000 (today) | unbounded (today) | unchanged |

Measured basis: 100 000 entries ≈ 391 MiB peak and ≈ 323 MiB steady. A second concurrent cap-sized build
would add another ≈230 MiB, which is why the global build bound is 1 under `Elevated`.

### 9.3 Search result budgets

| Budget | Normal | Elevated | Pressure |
| --- | --- | --- | --- |
| `find` results returned | 50 (UI default; 200 max) | 200 max | 100 max |
| `grep` matches collected | 100 000 | 50 000 | 20 000 |
| Bytes per match text | 2 000 chars (existing) | existing | existing |
| Submatches per match | 100 (existing) | existing | existing |
| Estimated retention | ~750 B of heap per match (~72 MiB at 100 000) | — | — |

Truncation must be **reported** in the tool result ("stopped at N matches by memory policy"), matching
WP-07's no-silent-loss rule. The cap is on collection, not on what the model sees: a truncated search is
still a successful search.

---

## 10. Memory budget proposal (4 GB target)

**Arithmetic, not a compatibility claim.** `4 GiB = 4 096 MiB`; Windows 11 and the shared GPU take a
reserve that dominates every row below, and that reserve is an assumption until WP-05.

| Line | Footprint (MiB) | Source |
| --- | --- | --- |
| OS, drivers, shared GPU reserve | 1 400 | **assumed** |
| **M_app (app budget)** | **2 696** | derived |
| Electron shell (main, GPU, 2 utility, 1 renderer) | 420 | **assumed** |
| Bun server, graph built, no index (M01) | 160 | measured |
| Search index, 100 000 entries, steady (M04b) | 323 | measured |
| Search build transient above steady (M04b peak − steady) | 68 | measured |
| `rg` child, worst observed (M11) | 34 | measured |
| Large grep retention, 100 000 matches (M11) | 72 | measured |
| One agent session | 150 | **assumed** |
| One browser view | 180 | **assumed** |
| LSP server, if WP-22 is approved | 120 | **assumed** |
| **Steady sum** | **≈ 1 353** | 50 % of M_app |
| **Peak sum (build + large grep)** | **≈ 1 527** | 57 % of M_app |
| **Unallocated** | **≈ 1 169** | |

Reading of the arithmetic, with its limits stated:

- The **measured** rows (server baseline + index + transients ≈ 657 MiB) fit a 4 GB profile with room to
  spare. That is the only claim supported by measurement.
- Five of the ten contributing lines (the largest of all, the OS reserve, included) are **assumptions**;
  only the Bun server, the index, its build transient, the `rg` child and the grep retention are measured.
  On a real 4 GB machine the failure mode is paging and responsiveness, which no number in this table
  captures.
- A VCS checkout above ~100 000 files has no cap today; at 2.3 KiB per path a 1 M-file checkout would
  consume the entire app budget on its own. This is the one measured-cost extrapolation that makes the
  4 GB target fragile.

---

## 11. Telemetry and diagnostics

Extend the existing capture rather than replacing it:

| Artifact | Change |
| --- | --- |
| `memory.json` | Add `at`, `rows[]`, `total`, `overlap`, `stale[]`, `unmeasured[]`, `state`, `budget` — the same identity as the live table |
| `memory-timeline.jsonl` | **New**, capture only: one snapshot per second for 60 s, so a trend is visible, not a single frame |
| `manifest.json` | Record `accountingVersion`, provider availability, and the sampling cadence used |
| Debug bar | A **Processes** panel: rows, `App total`, `Shared / overlap`, `Unmeasured`, state badge, and the index reservation per location |

Counters (in-memory ring buffer, exported in captures): builds started/completed/cancelled, evictions,
admission refusals by state and class, peak footprint per state, per-location entries, GC diagnostics run.

Privacy: no prompts, file contents, tokens or credentials in counters. Index entries are counts, not
paths. Heap snapshots remain an explicit user action with the existing 0700 directory and the existing
"snapshots contain prompts and file contents" warning.

Diagnostic reporting must be able to answer, for any capture: **which process, how big, measured when, by
which source, and does it reconcile.**

---

## 12. When memory information is unavailable

| Situation | Behaviour |
| --- | --- |
| A provider throws or times out (250 ms) | its rows become `unmeasured`, state `Unknown` if no provider succeeds; every other row still reports |
| Platform has no provider (non-Windows first) | provider reports `unsupported`; UI shows the subsystem as unmeasured, never as 0 MiB |
| `getAppMetrics` returns a process without memory info | row present, `footprintBytes: null`, included in `stale`/`unmeasured` counts |
| Accounting service itself fails | searches, sessions and UI continue; the panel shows the error and the last good snapshot's age |
| State unknown | admission falls back to **count limits only**, using the conservative tier (100 000 cap, one build), so the app never becomes unusable because instrumentation broke |

Rule: **memory accounting may never be a hard dependency of editing, searching or running a session.**
Unknown is not zero, and it is not a reason to block work.

---

## 13. Implementation phases

| Phase | Scope | Deliverable | Depends on |
| --- | --- | --- | --- |
| **P0** | This plan | `WP-04-PLAN.md` | R16 |
| **P1** | Accounting core + capture extension: row model, identity, providers, `memory.json` v2, capture script | Reconciling capture, property tests | P0 |
| **P2** | Live snapshot IPC + read-only process panel (delivered as Settings → Memory, P2.02), state computation, counters | UI table whose total equals Σ rows; `Unknown` handling | P1 |
| **P3** | Admission, reservations, eviction, output budgets, build cancellation — **policy wiring behind a flag, no defaults enabled** | Signals WP-07 consumes; feature-flagged | P2; approval |
| **P4** | 4 GB validation | WP-05 report; thresholds signed off | P3; hardware |

Estimated effort (queue estimate 2–3 d) applies to P1–P2. P3 is where WP-04 stops and WP-07 begins; the
split exists so the governor is not built on unvalidated numbers.

**Protocol constraint:** if P2 adds a server route for live snapshots, the public `HttpApi` changes and
`bun run generate` must be run from `packages/client` (AGENTS.md), and the client must not gain a runtime
dependency on Core.

---

## 14. Acceptance criteria

| # | Criterion | Phase | Test |
| --- | --- | --- | --- |
| 1 | `total == Σ rows` exactly (bytes), for every snapshot, including after a process exits mid-capture | P1 | property test over synthetic snapshots |
| 2 | `overlap` and `unmeasured` are present whenever they are non-empty; no row is silently dropped | P1 | fixture snapshots |
| 3 | A capture on this host lists main, GPU, renderers, server and `rg` children, and reconciles within 2 % of an independent tree walk | P1 | integration capture |
| 4 | Degraded mode: every provider failing yields `Unknown`, editable UI, working search | P1/P2 | fault-injected provider |
| 5 | Live panel total equals the capture total for the same instant (±1 sample) | P2 | UI test |
| 6 | States transition with hysteresis and are logged; no oscillation during a 100 k build | P2 | state-machine test |
| 7 | A cancelled build leaves no `rg` child and leaves the previous index serving | P3 | cancellation test (R09 method) |
| 8 | Eviction drops an idle index, the next query rebuilds correctly, and RSS returns after a labelled GC | P3 | eviction test |
| 9 | Output budgets truncate and **report** truncation | P3 | large-output test |
| 10 | Admission refuses/queues with a reason and releases every reservation on interruption | P3 | reservation test |
| 11 | Thresholds and budget rows are signed off, with measured vs assumed labelled | P4 | D-07 sign-off |

---

## 15. Validation plan

### 15.1 Runnable on this 16 GB host

| Test | Fixture | Pass criterion |
| --- | --- | --- |
| Normal search | 1 000 files | peak ≤ baseline + 32 MiB; duration ≤ 500 ms; results exact |
| 100 k index build | 100 000 files | peak ≤ 420 MiB; steady ≤ 350 MiB; duration ≤ 5 s |
| Concurrent searches | 10 000 files, 2 callers | one build, ≤ 2 `rg` children, peak ≤ M04 + 32 MiB |
| Cancelled searches | 20 cancellations | all settle, 0 surviving children, ≤ 5 MiB creep after GC |
| Large output | 100 000 matches | cap enforced and reported; peak ≤ 340 MiB |
| Index eviction | 10 locations, mixed sizes | evicted rows disappear, total drops, rebuild correct |
| Browser + search | dev app, one panel | both subsystems appear as rows; total reconciles |
| Reconciliation | any capture | `Σ rows == total`; tree cross-check within 2 % |
| Degraded mode | providers stubbed to fail | `Unknown` state, no functional loss |
| Low-memory simulation | Windows Job Object with a commit limit | app enters `Pressure`/`Critical`, refuses gracefully, no crash, no data loss |

The Job Object route (`CreateJobObjectW` + `JOB_OBJECT_LIMIT_PROCESS_MEMORY`) is the only way to produce
memory pressure on a 15.7 GiB host without a VM. It limits one job's commit, not system-wide pressure, so
it validates the **policy ladder**, not the OS behaviour — record that distinction in the results.

### 15.2 Requires a real 4 GB Windows machine (WP-05)

| Test | Why it cannot run here |
| --- | --- |
| Full matrix under real paging | Job Objects limit commit, not physical pressure or page-file behaviour |
| Windows memory compression / page-file interaction | OS-level effects invisible on 16 GiB |
| Shared GPU memory on a 4 GB UMA machine | depends on hardware and driver |
| Browser + agent + search together | requires the packaged app under real pressure |
| Usability thresholds ("usable" vs "unsupported") | product decision D-07 measured on target hardware |
| LSP + search | **blocked twice**: no LSP in the repository (WP-06 deferred, WP-22 proposed) and no 4 GB host |

---

## 16. Unresolved decisions

| ID | Question | Recommendation | Owner |
| --- | --- | --- | --- |
| D-WP04-1 | Which metric is the displayed total: RSS or private commit? | **RSS**, with an explicit `overlap` line and `private` as a secondary column; RSS is what a governor must bound and what stays resident (M12b-gc) | architecture review |
| D-WP04-2 | May production force a GC after eviction? | **No in v1.** Rely on eviction + refusal; allow `Bun.gc` only in labelled capture diagnostics | product + runtime |
| D-WP04-3 | Should the VCS index get an entry cap? | **Yes for ≤ 8 GB tiers** (100 000), pending a VCS-path measurement at the cap (R16 measured 10 000 only) and Q5 | WP-05 + product |
| D-WP04-4 | The numeric thresholds in §6 | Proposal: 60/80/92 % with 5/5/7 pp recovery bands and 15/15/30 s dwell | D-07 sign-off |
| D-WP04-5 | Telemetry retention | In-memory ring buffer (5 min) plus opt-in file timeline; no background recording by default | product |
| D-WP04-6 | Are browser/agent reservations static or measured? | Static for v1, replaced by WP-05 measurements; a wrong reservation must never exceed the real cost | WP-05 |
| D-WP04-7 | Does an LSP row exist before WP-22 is approved? | Show `unmeasured`; reserve nothing until the decision | product |

---

## 17. Risks and non-goals

| Risk | Mitigation |
| --- | --- |
| Shared pages make `Σ rows` exceed physical usage | Show `overlap`; never claim equality with the tree; use private bytes as the secondary column |
| Sampling perturbs the measurement | 2 s live cadence; 25 ms only in explicit captures; sampler runs off the critical path |
| Platform APIs differ (Windows Toolhelp/psapi vs macOS libproc vs Linux /proc) | Provider abstraction with an explicit `unsupported` state, never a silent zero |
| Pid recycling creates phantom rows | Creation-time validation (R16 §7 lesson), asserted by a unit test |
| Reservation deadlock or leak | Release on scope close, interruption and failure; a reservation TTL with a logged warning |
| Thresholds built on a 15.7 GiB host mislead 4 GB users | Thresholds are policy; no compatibility claim before WP-05; the budget table labels every assumed row |
| WP-25/WP-22 add unmeasured subsystems | Their rows start as `unmeasured` with reservations only after measurement |
| Scope drift into enforcement | P3 is feature-flagged and WP-07 owns activation; WP-04 ships observability first |

Non-goals: changing search semantics, changing `SessionRunCoordinator`, adding a settings UI for budgets,
or publishing any memory number without an evidence ID.

---

## 18. Handoffs

| Consumer | Receives |
| --- | --- |
| **WP-05** (this plan's §15.2) | Method, budget rows, threshold proposal, and the list of measurements still missing (Electron, agent, browser, LSP, 4 GB pressure) |
| **WP-07** | Row kinds, reservations, state machine, concurrency classes, cancellation and eviction levers |
| **WP-18** | The measurement method and the rule that numbers are comparable only when produced by the same providers and cadence |
| **WP-02 Q5** | Measured evidence that the 100 000-entry cap fits and the VCS path is the unbounded risk; no cap change made |

---

## 19. Traceability

| Issue | Status after this plan | Remaining work |
| --- | --- | --- |
| OB-004 — memory totals do not reconcile | **Designed** (identity in §4.2, UI in §11) | P1–P2 implementation |
| OB-005 — unverified 4 GB claim | **Still unverified** | WP-05 on real hardware |
| OB-006 — no central governor | **Inputs defined** (§6–§8) | WP-07 policy + implementation |
