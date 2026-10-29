# WP-04 P2.05.01 — Memory pressure states, hysteresis and diagnostics (design)

**Date:** 2026-10-28
**Branch / HEAD:** `main` / `2e70336124b1fd29b9b432cd156400d7595d2fb6` (working tree dirty: the whole WP-04 change
set and the WP-03 documentation are uncommitted)
**Status:** **PASS — design delivered, nothing approved, nothing implemented.** The thresholds below are a
**proposal**; no state machine, counter or budget exists in code, and this document authorises none.
**Mode:** read-only audit plus documentation. No production code, test, schema, configuration or dependency was
changed; no sampler, timer or enforcement was added.
**Canonical scope:** [WP-04-PLAN.md](./WP-04-PLAN.md) §6 (pressure states), §11 (telemetry), §12 (unavailable
memory), decision **D-WP04-4**; [PLANNING-QUEUE.md](./PLANNING-QUEUE.md) §2 `WP-04`.
**Predecessor:** [WP-04-D3.md](../evidence/WP-04-D3.md) — a retained, validated Electron capture.

> **What this is for.** WP-04 measures; **WP-07 enforces**. This document defines what "the application is under
> memory pressure" means as a *classification*, how it is prevented from flapping, and what minimal diagnostics
> make a classification auditable. It does not cancel work, refuse work, evict anything or terminate anything.

---

## 1. Prerequisites

D3 is **COMPLETE**: one bounded capture of the running dev app is retained at
`doc/fix/memory-captures/2e70336124b1/20261028-190159-2b674f/` with 18/18 validation checks passing
([WP-04-D3.md](../evidence/WP-04-D3.md)). The measurement surface this design reads was inspected on disk, not
recalled:

| Signal | Where it exists today | Usable for classification |
| --- | --- | --- |
| Measured footprint (`totalAccountedBytes`) | `Memory.reconcile` → `MemoryReport.Totals` | **yes** — bytes, from the same rows the panel shows |
| Completeness (`complete`/`partial`/`unknown`) | `MemoryReport.Completeness` | **yes** — decides whether a total is classifiable at all |
| Tree consistency (`treeConsistent`) | `Memory.reconcile` | **yes** — a tree larger than the rows means a process left mid-snapshot |
| Host physical memory (`environment.totalPhysicalBytes`) | `memory.json` v2 only, null when unknown | **yes for the budget**, but the live snapshot does not carry it |
| Available physical / commit headroom | **nowhere** | **no** — no provider exists (§4.3) |
| A budget (`M_app`) | **nowhere** — `state`/`budget` were explicitly deferred at P1.03 | **no** — derived here, unapproved |
| A pressure state, counters, ring buffer | **nowhere** — no memory-pressure state, hysteresis, memory budget or diagnostic counter exists in `packages/**` outside comments (token/reasoning "budget" fields elsewhere are unrelated) | **no** |

So the classification contract is new, but the quantity it classifies is not: it is the number the Memory page
already displays and reconciles.

## 2. The classified quantity

**One number, one definition.**

```
shareBp = floor(footprintBytes * 10_000 / budgetBytes)      // basis points, integer, 0…10_000+
```

- `footprintBytes` is `totals.totalAccountedBytes` — the measured sum of counted rows, never the tree, never an
  estimate, never a second reading. One snapshot, one instant.
- Integer basis points keep every boundary exact and every test deterministic; percentages are display only, so
  no comparison ever depends on float rounding. `shareBp` is **not clamped**: a value above 10 000 is a real,
  reportable state (the app exceeded its budget) and clamping would hide it.
- `budgetBytes` (`M_app`) is a **policy input, not a measurement** (WP-04-PLAN §4.1). It is derived, not measured:

```
budgetBytes = totalPhysicalBytes - max(1_400 MiB, floor(totalPhysicalBytes * 0.34))
```

This reproduces the plan's 4 GB profile exactly — `4 096 MiB − 1 400 MiB = 2 696 MiB = 2 826 960 896 B` — and
applies the same ratio (`M_app ≈ 0.66 × physical`) above the point where the 1 400 MiB floor dominates. On this
host (`16 876 888 064 B`) it yields a 5 738 141 941 B reserve and **11 138 746 123 B ≈ 10 622.7 MiB**.

The reserve is an **assumption** (WP-04-PLAN §10 already labels the 1 400 MiB OS/shared-GPU reserve as assumed and
WP-05 owns replacing it). Its sensitivity matters more than its exact value: at a 1 800 MiB reserve the 4 GB
budget falls to 2 296 MiB, and the plan's own fully-loaded peak (1 527 MiB) becomes **66.5 %** — permanently
`ELEVATED` instead of mid-`NORMAL`. That is a threshold-calibration question for D-07, not something this design
can settle without 4 GB hardware.

## 3. States

Five states, lowercase literals in code: `normal`, `elevated`, `high`, `critical`, `unknown`. The plan's §6 calls
`high` **"Pressure"**; the task that commissioned this design calls it `HIGH`, and since no enum exists yet the
name is free — **AD-5** records the choice rather than letting two documents drift.

| State | Meaning (an observation, not an action) | Entry (`shareBp`) | Exit | Minimum dwell before leaving | Recovery |
| --- | --- | --- | --- | --- | --- |
| `normal` | Footprint is inside the expected operating band. | — (default when no threshold is met) | — | — | — |
| `elevated` | Above the expected operating band; headroom for one more heavy operation is shrinking. | **≥ 6 000** (60 %) | **< 5 500** (55 %) | **15 s** of observations | `normal` |
| `high` | The app is consuming most of its budget; only work against memory already spent is safe. | **≥ 8 000** (80 %) | **< 7 500** (75 %) | **15 s** | `elevated` or `normal` (recomputed, §5) |
| `critical` | The budget is effectively exhausted; paging or an allocation failure is plausible. | **≥ 9 200** (92 %) | **< 8 500** (85 %) | **30 s** | `high`, `elevated` or `normal` (recomputed) |
| `unknown` | No trustworthy measurement exists, so no claim is made. Never rendered as `normal`. | any non-classifiable input (§6) | — | — | first classifiable snapshot |

On the 4 GB profile (`M_app = 2 696 MiB`) the numeric bands are:

| Boundary | Smallest entry / largest exit byte count | MiB |
| --- | --- | --- |
| `elevated` entry / exit | 1 696 176 538 / 1 554 828 492 | 1 617.6 / 1 482.8 |
| `high` entry / exit | 2 261 568 717 / 2 120 220 671 | 2 156.8 / 2 022.0 |
| `critical` entry / exit | 2 600 804 025 / 2 402 916 761 | 2 480.3 / 2 291.6 |

Band widths are **5 pp** below `elevated`/`high` and **7 pp** below `critical` (135 MiB and 189 MiB on the 4 GB
profile).

### 3.1 Why these numbers

1. **They are the plan's proposal, not new ones.** §6 and D-WP04-4 already propose 60/80/92 % with 5/5/7 pp
   recovery bands and 15/15/30 s dwell. Changing them here without 4 GB data would be churn; the design instead
   documents what they imply and what they cannot see.
2. **The dwell exceeds every measured transient.** The longest measured memory event is a 100 000-entry index
   build at 3.4 s (M04b), then a 100 000-match grep at 1.7 s (M11). 15 s of observation prevents a completed
   build from immediately re-arming the state, and 30 s for `critical` keeps a genuine exhaustion episode visible
   long enough to be acted on and recorded.
3. **The bands exceed sampling noise but not a build.** On the 4 GB profile one cap-sized build moves the
   footprint by **230.4 MiB = 8.5 pp** (M04b: 160.6 → 391.0 MiB), a large grep by **5.2 pp** (M11: +140 MiB), and
   a build's transient above steady by **2.5 pp** (68 MiB). A 5 pp band is smaller than a full build, so a build
   that starts in `normal` and ends below the budget can legitimately show `normal → elevated → normal`; that is
   a correct description of two different footprints, not flapping. What the band does prevent is oscillating
   around the entry line itself, which is the actual failure mode.
4. **The calibration has a thin margin, and that is a finding.** WP-04-PLAN §10's own arithmetic puts a fully
   loaded 4 GB profile at **1 353 MiB (50.2 %)** steady and **1 527 MiB (56.6 %)** during a build plus a large
   grep — **3.4 pp (≈ 91 MiB) below the `elevated` trigger**. So on 4 GB, `elevated` is reached by roughly one
   assumed browser view (180 MiB ≈ 6.7 pp) or one agent session (150 MiB ≈ 5.6 pp). That is defensible — the
   state is supposed to mean "no room for more" — but it means `elevated` will be **common** on 4 GB, not
   exceptional, and any product intent that reads `elevated` as "something is wrong" is mis-calibrated. Recorded
   for D-07 rather than silently retuned.
5. **They are unvalidated on the target.** Every percentage here is applied to an assumed reserve. No 4 GB run
   exists (WP-04-PLAN §1: 4 GB behaviour **NOT MEASURED**), so these thresholds are a hypothesis with arithmetic,
   not a finding. **No 4 GB compatibility claim follows from this document.**

### 3.2 Second input considered and deferred

App share alone cannot see system-wide pressure: Defender, Windows Update or another browser can exhaust physical
memory while the app sits at 40 % of its budget. The honest second signal is OS headroom, and no provider exists
for it. **Not part of v1**; if approved it is a separate read-only provider (P2.05.06) feeding a second ladder,
with **worst-state-wins**:

| State | `availablePhysicalBytes` ≤ (whichever is smaller) | Exit |
| --- | --- | --- |
| `elevated` | 15 % of physical **or** 768 MiB | ≥ 20 % / 1 GiB |
| `high` | 8 % / 384 MiB | ≥ 11 % / 512 MiB |
| `critical` | 4 % / 192 MiB | ≥ 6 % / 288 MiB |

Numbers are illustrative for AD-9 only; they are not implemented, not approved, and must not appear in a UI or a
release note before they are.

## 4. Where a state can be computed

**There is no sampler, and this design adds none.** The live path is on demand: the Memory page reads once on
mount and once per Refresh (`memory-page.tsx`), and `liveMemory` coalesces concurrent reads. A state is therefore
computed **when a snapshot is read**, by a pure function, and the caller holds the result in memory.

Consequences, stated plainly because they bound what the state can mean:

- **A single read cannot both enter and leave a state.** Opening the page once yields an entry-only
  classification; dwell only matters across repeated reads. Today that means repeated Refresh or a future
  consumer authorised to sample (WP-07). The design does not pretend a 15 s hysteresis is active while nothing is
  sampling.
- **A reading is a statement about its own instant.** `Pressure.reading` carries `at`; anything that consumes the
  state must check its age (`Pressure.stale(reading, now, 10_000)`), and the panel must render the timestamp next
  to the badge. A page held open is not live data, so no timer is introduced to fake freshness.
- **No state is persisted.** Nothing is written into `memory.json`, no file log, no IPC field, no protocol
  change. Persisting a state would bump the artifact version and is deliberately out of scope (AD-8).

The evaluator is a pure reducer, which is what makes §9 testable without clocks, Electron or a process table.

## 5. Hysteresis state machine

State is `previous` plus one input; the output is the next state and the transition (if any).

```
input = { at, footprintBytes, budgetBytes, completeness, treeConsistent }

classifiable = budgetBytes !== null
            && budgetBytes > 0
            && completeness === "complete"
            && treeConsistent !== false
            && footprintBytes > 0

if (!classifiable)                         -> unknown   (reason from §6)
shareBp = floor(footprintBytes * 10_000 / budgetBytes)

// 1. Rising: immediate, and may skip levels.
target = highest state whose entry threshold shareBp meets
if (target > previous)                     -> target     (reason "entry")

// 2. Falling: one dwell clock, re-evaluated against the current reading.
if (previous === normal)                   -> normal
if (shareBp < exit(previous)) {
    belowSince ??= at
    if (at - belowSince >= dwell(previous) && no observation gap > 10_000) {
        next = highest state whose entry threshold shareBp meets   // may drop several levels
        -> next                                                (reason "exit")
    }
} else {
    belowSince = null                      // any sample back inside the band resets the clock
}
-> previous                                (no transition)
```

Rules the pseudo-code encodes:

1. **Rising is immediate.** Entering on the sample that crosses the line (the plan's rule) is kept. The
   alternative — two consecutive samples — was rejected: with on-demand reads the second sample may be minutes
   away, so a real spike would be under-reported for that whole window. A single anomalous reading is already
   constrained by `Memory.reconcile` (a process cannot be counted twice in one snapshot, and stale rows are
   excluded), and it can only raise the state, which is the safe direction.
2. **Levels are skipped upward.** 30 % → 95 % goes straight to `critical`; a ladder that stops at `high` would
   under-report the instant it is measured.
3. **Descent recomputes instead of stepping.** When the dwell for the current state is satisfied, the next state
   is the one the *current* reading supports, so 95 % → 40 % ends at `normal` rather than pausing at `high` for
   another 15 s while reporting a state the measurement contradicts. The dwell still applies (30 s in that
   example), so a single low sample cannot drop a `critical` classification.
4. **One clock, reset by any recovery.** `belowSince` resets when the reading returns to or above
   `exit(previous)`, and on entering a new state.
5. **Unobserved time does not count as "continuously below".** A gap longer than `10 000 ms` between observations
   invalidates the clock, because nothing was observed during it. This is the one rule that makes dwell honest
   without a sampler.
6. **`unknown` is a latch, not a level.** It is entered whenever the input is not classifiable, and left only by a
   classifiable snapshot — which establishes the state **directly from the entry thresholds with no dwell**
   (`reason: "established"`). There is no hysteresis across an unknown episode because there is no continuous
   history to be hysteretic about.
7. **No no-op transitions.** A transition is emitted only when `next !== previous`; the reducer is deterministic
   in `(previous, input, belowSince)`, so replaying the same inputs yields the same transitions in the same order.

### 5.1 Transitions

| From → to | Emitted when | Recorded reason |
| --- | --- | --- |
| any → `elevated`/`high`/`critical` | entry threshold met on a classifiable snapshot | `entry` |
| `elevated`/`high`/`critical` → lower | exit threshold held for the dwell over observations | `exit` |
| any → `unknown` | input not classifiable | `unknown` + a §6 code |
| `unknown` → any | first classifiable snapshot | `established` |
| same → same | every other sample | none (counters only) |

`unknown → unknown` emits a transition **once per episode** (on first entry) and while it stays unknown only
increments counters; repeating the same reason on every Refresh would flood the ring with one incident. A later
recovery and a new unclassifiable reading is a new episode and does emit one transition.

## 6. When the measurement cannot be classified

| Condition | State | Code | Behaviour |
| --- | --- | --- | --- |
| `completeness === "unknown"` (nothing counted) | `unknown` | `no-measurement` | No claim; the page already reports why per row. |
| `completeness === "partial"` (stale/failed/unsupported/unmeasured rows) | `unknown` | `partial-measurement` | Deliberate: a partial total is a **lower bound**, so it can neither prove pressure nor prove its absence. Classifying it would make an undercount look calm. |
| `treeConsistent === false` | `unknown` | `snapshot-inconsistent` | The tree is larger than the rows, so a process left mid-snapshot and the total undercounts. |
| `budgetBytes === null` (no `totalPhysicalBytes`) | `unknown` | `no-budget` | Never divide by a missing budget, never assume 4 GB. |
| `budgetBytes` < 2 GiB (implausible host reading) | `unknown` | `implausible-budget` | Guards a truncated `totalPhysicalBytes`; a real 4 GB machine is well above it. |
| observation older than `10 000 ms` at consumption | `unknown` | `stale-observation` | Applied by the consumer via `Pressure.stale()`, not by the reducer. |

The rejected alternative is worth recording: classifying a `partial` total as a floor (raise allowed, descend
forbidden) preserves more information, but it makes a permanently unsupported provider freeze the state at
`elevated`/`high` forever — a worse failure than saying "I cannot measure this right now". `unknown` is the honest
answer to an incomplete measurement, and it is already the plan's §12 rule that unknown is never zero.

## 7. Diagnostics

### 7.1 Counters

In memory only, fixed shape, fixed bounds:

```ts
type State = "normal" | "elevated" | "high" | "critical" | "unknown"

type Transition = {
  seq: number                        // monotonic, survives ring truncation
  at: number
  from: State
  to: State
  reason: "entry" | "exit" | "unknown" | "established"
  code: string | null                // §6 code for "unknown"
  shareBp: number | null
  footprintBytes: number | null
  budgetBytes: number | null
  observedGapMs: number | null       // time since the previous observation
}

type Counters = {
  observations: number
  byCompleteness: { complete: number; partial: number; unknown: number }
  transitions: readonly Transition[] // ring, last 64
  droppedTransitions: number         // truncated from the ring, never lost from seq
  current: { state: State; since: number; samples: number }
  episodes: Record<State, number>    // transitions into each state
  recoveries: number                 // exits to a lower state
  observedMs: Record<State, number>  // attributed across observation intervals
  unobservedMs: number               // gaps > 10 s
  peak: { shareBp: number; footprintBytes: number; at: number } | null
  failures: {
    unmeasuredSubsystems: number
    staleRows: number
    unavailableRows: number
    unsupportedRows: number
    collectionErrors: number
    duplicatesDropped: number
  }
  lastKnown: { state: State; at: number } | null
}
```

- **Bounded:** 64 transitions of primitives ≈ 6 KB, everything else is integers. No unbounded array, no growth
  with runtime, no per-process entry.
- **Aggregate only:** counters are counts, not rows. No pid, start time, category list, path, command line,
  prompt, file content or provider message is stored. A failure is a number, so a provider's error text — which
  can contain a path — never enters the diagnostic buffer.
- **`seq` never resets** when the ring truncates, so a reader can detect loss via `droppedTransitions` instead of
  silently seeing a shorter history.
- **`observedMs` is observed time, not wall time.** Each interval between consecutive observations ≤ 10 s is
  attributed to the state in effect at its start; longer gaps go to `unobservedMs`. It is labelled that way in any
  display, because without a sampler it is not "time spent under pressure".
- **`peak`** tracks the highest `shareBp` ever observed, so a spike that was seen once is not lost when the state
  recovers.

### 7.2 Logging

One line per transition, written through the existing debug logger (`ctx.log.write`), never per sample:

| Transition | Level | Example |
| --- | --- | --- |
| → `elevated`, → `high` | `info` | `memory pressure normal → elevated (entry) share 61.2% footprint 1.61 GiB budget 2.63 GiB` |
| → `critical` | `warn` | `memory pressure high → critical (entry) share 92.4% footprint 2.43 GiB budget 2.63 GiB` |
| → lower state | `info` | `memory pressure critical → normal (exit after 30.0 s) share 39.8%` |
| → `unknown` | `warn` (once per incident) | `memory pressure normal → unknown (partial-measurement)` |

Rules: no pid, no process name, no path, no budget row detail — only the state pair, the reason, the share and the
two byte figures. No file output, no log rotation, no persistence; the session's own log is the record. Nothing is
emitted when the state does not change.

## 8. Safety boundaries

Classification is read-only. This design and any implementation of it **must not**:

- terminate, suspend, throttle or lower the priority of any process;
- cancel a session, tool call, index build or search;
- evict a cache or an index, or drop collected results;
- refuse, queue or delay task admission — including at `critical`;
- force a garbage collection;
- poll, schedule a sampler, install a timer or observe while nothing is displayed;
- change Electron startup, window creation or IPC surface.

Those are **WP-07** behaviours and each needs separate authorisation. `critical` here means "the measurement says
the budget is exhausted and the UI/diagnostics may say so" — nothing more. A user must be able to keep working in
every state, including `unknown`; if the state were ever wired to admission, the plan's §12 rule applies: unknown
falls back to count limits only, so broken instrumentation never blocks work.

## 9. Synthetic test scenarios

Fixtures only: byte counts, basis points and timestamps. No process table, no Electron, no clock. Each row is one
test of the pure reducer.

| # | Scenario | Expected |
| --- | --- | --- |
| 1 | First classifiable sample at 30 % | `unknown → normal`, reason `established` |
| 2 | First classifiable sample at 65 % | `unknown → elevated`, reason `established` (levels skipped) |
| 3 | Ramp 30 → 65 → 85 → 95 % | `normal → elevated → high → critical`, one transition each, `seq` monotonic |
| 4 | 95 % then 40 %, 30 s of observations | `critical → normal` in **one** transition after the dwell, not a step through `high` |
| 5 | 95 % `critical`; 80 % observed for 20 s; then 88 % | `belowSince` reset, state stays `critical` |
| 6 | 95 % `critical`; next observation 40 % after 11 s | Gap invalidates the clock: stays `critical`, then `normal` only after 30 s of observations below 85 % |
| 7 | Boundary exactness: 5 999 / 6 000 bp; 5 499 / 5 500 bp after dwell | 5 999 → `normal`; 6 000 → `elevated`; 5 500 is **not** an exit (strict `<`); 5 499 exits |
| 8 | 80 % exactly | `high` (entry is `≥`), and `high`'s exit is `7 500`, so 80 % does not start the clock |
| 9 | `completeness: partial` at 95 % while `normal` | `unknown` (`partial-measurement`); **no** `critical` claim |
| 10 | `completeness: unknown`, 0 rows | `unknown` (`no-measurement`), `footprintBytes` not divided |
| 11 | `treeConsistent: false` | `unknown` (`snapshot-inconsistent`) |
| 12 | `budgetBytes: null` (host did not report RAM) | `unknown` (`no-budget`) |
| 13 | `budgetBytes` below 2 GiB | `unknown` (`implausible-budget`) |
| 14 | Same snapshot repeated 100× | One transition; `current.samples` 100; `observedMs` accumulates; ring unchanged |
| 15 | 100 alternating entries/exits | Ring holds 64, `droppedTransitions` 36, `seq` continues past 100 |
| 16 | Unknown episode: `critical` → `unknown` → 30 % | `unknown` once, then `normal` immediately (`established`, no dwell); `episodes.unknown` 1 |
| 17 | `unknown` → 95 % | `critical` directly from entry thresholds |
| 18 | Time accounting: observations at 0/2/4/6 s, then 36 s | `observedMs` totals 6 s for the state in force; `unobservedMs` 30 s |
| 19 | Peak: 95 % then 20 % | `peak.shareBp` 9 500 retained after the recovery |
| 20 | Determinism: the same input array twice | Byte-identical counters and transition list |

Also asserted at the contract level: `shareBp` is never clamped; a negative or non-integer byte value is rejected
by the schema rather than coefficient-corrected; and no evaluator output contains a pid or a message string.

**Not tested here, and not claimed:** a 100 000-entry build producing no oscillation on real hardware (plan §14
criterion 6). That needs the implemented evaluator wired to a real sampling consumer, which is a later task.

## 10. Approval decisions required

None of these has been taken. Each is a policy choice, not a defect.

| ID | Decision | Recommendation | Owner |
| --- | --- | --- | --- |
| **AD-1** | Budget formula `physical − max(1 400 MiB, 34 %)`, giving 2 696 MiB at 4 GB and 10 622.7 MiB on this host | Accept as the v1 policy input, labelled assumed until WP-05 | D-07 |
| **AD-2** | Entry thresholds 60 / 80 / 92 % of `M_app` | Accept (unchanged from plan §6) | D-07 |
| **AD-3** | Exit bands 55 / 75 / 85 % and dwell 15 / 15 / 30 s | Accept; revisit with 4 GB data, since a single build moves 8.5 pp | D-07 |
| **AD-4** | Rising is immediate (single sample); descending recomputes after dwell | Accept, per §5 rule 1 | D-07 |
| **AD-5** | State names `normal` / `elevated` / `high` / `critical` / `unknown` (plan §6 says "Pressure" for `high`) | Accept `high`; correct the plan's table | architecture |
| **AD-6** | A `partial` snapshot is **not** classifiable (`unknown`) instead of a lower-bound classification | Accept; the alternative freezes the state permanently | architecture |
| **AD-7** | `treeConsistent === false` ⇒ `unknown` | Accept | architecture |
| **AD-8** | Diagnostics are in-memory only (64 transitions), no persistence, no artifact field | Accept for P2 | product |
| **AD-9** | OS headroom as a second input | Defer; needs a new read-only provider and its own evidence | D-07 + WP-05 |
| **AD-10** | Whether the Memory page shows the state badge | Recommend showing it **only after AD-1–AD-4 are signed**, labelled "proposed thresholds" until WP-05 data exists; otherwise no badge | product |

## 11. Implementation subtasks

Ordered, each small enough to verify on its own. **None is started.**

| ID | Deliverable | Depends on | Est. |
| --- | --- | --- | --- |
| **P2.05.02** | Threshold and contract approval: AD-1…AD-8 recorded in the decision register (documentation only) | D-07 | 0.5 h |
| **P2.05.03** | `@openbots/schema/memory-pressure`: `budgetOf`, `evaluate`, `stale` — the pure reducer of §2/§5, no wiring; scenarios 1–8, 11–13, 16–17, 20 | P2.05.02 | 0.5 d |
| **P2.05.04** | Counters ring of §7.1 plus one-line transition formatting; scenarios 9–10, 14–15, 18–19 | P2.05.03 | 0.25 d |
| **P2.05.05** | Memory page: state badge, share in %, observation age, last three transitions — read-only, semantic theme tokens, no new request, no timer | P2.05.04 + AD-10 | 0.5 d |
| **P2.05.06** | *(deferred)* OS-headroom provider and worst-wins ladder of §3.2 | AD-9 | 1 d |
| **P2.05.07** | *(deferred)* Persist the state in `memory.json` (would bump the artifact version) | AD-8 reversal | 0.5 d |

Only P2.05.03 and P2.05.04 are new code before the UI; both are pure and testable without Electron, which keeps
the risk of this feature to a display change plus a schema module.

## 12. Remaining risks

| Risk | Mitigation |
| --- | --- |
| Thresholds calibrated on assumptions, presented as fact | Every row is labelled proposed; no 4 GB claim; AD-1–AD-4 gate implementation |
| `elevated` becomes the normal 4 GB state (3.4 pp margin) | Recorded for D-07; WP-05 measures the reserve before any user-facing wording implies a fault |
| No sampler ⇒ dwell rarely exercised | Stated in §4; the state is "at last observation" with its timestamp; no timer introduced to hide it |
| A `partial` measurement hides real pressure | State becomes `unknown`, and the page already lists the missing subsystem; no state is claimed from a lower bound |
| Counters grow or leak | Fixed 64-entry ring, integers only, no provider strings, `seq`/`droppedTransitions` make truncation visible |
| State treated as enforcement before WP-07 | §8 boundaries; the reducer returns data only and every action it must not take is listed |
| Two vocabularies (`Pressure` vs `high`) drift | AD-5 settles the enum and the plan table is corrected in the same change |

## 13. Files

| Path | State |
| --- | --- |
| `doc/fix/planning/WP-04-P2-05-PLAN.md` | **new** — this design |
| `doc/fix/planning/MASTER-IMPLEMENTATION-TIMELINE.md` | modified — P2.05.01 delivered / awaiting review, P2.05 blocked on approval |
| `doc/fix/planning/WP-04-PLAN.md` | modified — status line only |
| `doc/fix/planning/PLANNING-QUEUE.md` | modified — WP-04 status |

No production code, test, schema, configuration or dependency was changed, and no state is computed anywhere yet.

## 14. Rollback

Delete this document and the three status lines it adds. Nothing else refers to it, and no runtime behaviour
changed, so there is nothing to revert in code.
