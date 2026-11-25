# WP-FIX-09C — Background scheduler: architecture verification and missed-occurrence accounting

## 1. Baseline

| Item | Value |
| --- | --- |
| Base | `origin/main` = `91c817f2` |
| Worktree | `D:\app\proj\openbots-dev` (reused; no clone, no reinstall) |
| Branch | `fix/OB-scheduler-workflow-closure` |
| Disk | 252 G available before and after |
| Prerequisites | WP-FIX-09A delivered (CLI startup, dependency recovery); WP-FIX-09B pushed on its own branch |

## 2. What the scheduler already does

Read from source before changing anything. Several items historically reported as blocked are already
implemented, so they are recorded here with the file that proves it rather than reimplemented:

| Capability | Where | State |
| --- | --- | --- |
| Detached background service | `packages/client/src/service-contender.ts` (`detached: true`, `windowsHide`, `child.unref()`) | Service is spawned detached and unref'd, so it is not tied to the Electron process |
| Service discovery and replacement | `packages/client/src/effect/service.ts` (`discover`, `incumbent`, `ensure`, `stop`) | Reuses a healthy compatible server, replaces a mismatched one |
| Registration ownership | `packages/cli/src/services/service-registration.ts` | Writes `service.json` atomically; an incumbent that finds itself replaced shuts down |
| Scheduler execution host | `packages/server/src/schedule-ticker.ts` | A scoped fiber in the **server** ticks every 10 s, independent of any window |
| Durable due time | `schedule.next_run_at` | Plans survive restarts |
| Duplicate prevention | `schedule_run` unique `(schedule_id, slot)` + `claim()` `onConflictDoNothing` | A slot can be claimed once across ticks, restarts and processes |
| Crash reconciliation | `Schedule.reconcile()` | `running` rows left by a dead process become `interrupted` |
| Cron + IANA zones + DST | `packages/core/src/schedule/cron.ts` | Hand-rolled five-field parser, `Intl`-sampled offsets, `toInstant` correction |
| Timeout | `RUN_TIMEOUT = "2 hours"` | A hung run is recorded `interrupted` |
| History, health, cancel, run-now, manual retry | `packages/core/src/schedule.ts` | Present and used by the desktop screen |

That means the *architecture* for "execution after the desktop closes" is in place: the desktop talks to
the detached service's HTTP API, and the ticker lives in that service, not in the renderer.

## 3. Confirmed defect — D-09C-01: unbounded catch-up and invisible missed occurrences

`tick()` claimed the due slot and then replanned from **that slot**:

```ts
const slot = info.nextRunAt ?? now
const run = yield* claim(info, slot, "scheduled", 0)
const next = info.kind === "once" ? null : nextRunAt(info, slot)
```

When the service, the computer or the process was unavailable for a while, the stored `next_run_at` stayed
in the past. Each subsequent tick (every 10 s) re-read that same stale row, claimed the *next* slot in the
sequence, and replanned one step forward from it — still in the past. The result was a backlog replayed one
occurrence per tick until it caught up.

Concrete shape: a five-minute schedule left unrun for eight hours has ~96 due slots; the service would
execute them roughly one every ten seconds for about sixteen minutes, each dispatching a full agent prompt.
That is unbounded catch-up, which the scheduler must not do, and it is also invisible: the skipped slots
were never recorded anywhere, so the history showed a normal sequence of runs and the person could not tell
that a gap had occurred.

Root cause: replanning used the old slot unconditionally, and no code recorded which occurrences a gap
skipped.

## 4. Implementation

### 4.1 Recorded missed occurrences — `packages/schema/src/schedule.ts`

`Schedule.RunStatus` gained `missed`. The status column is text, so **no migration is required**.

### 4.2 Bounded catch-up — `packages/core/src/schedule.ts`

- `LATE_GRACE = 60_000`: a tick within a minute of its slot is normal jitter and keeps slot-aligned
  replanning, so a five-minute interval does not drift later by however long each tick took.
- `MISSED_LIMIT = 50`: one gap records at most fifty skipped occurrences. A shutdown measured in days
  cannot grow the history without bound.
- `missedSlots(info, slot, now, limit)` — new export: the occurrences strictly after the claimed slot and
  strictly before `now`, walked with the same `nextRunAt` the scheduler already trusts, so cron zones and
  DST are handled by the existing arithmetic rather than a second implementation.
- `recordMissed(info, slot, now)`: writes one row per skipped occurrence with status `missed`, trigger
  `scheduled`, the intended instant as both start and completion, and an explanatory error. The rows reuse
  the unique `(schedule_id, slot)` key, so a repeated tick cannot duplicate them.

`tick()` now replans from `now` when the slot is late, and records the gap:

```ts
const late = now - slot > LATE_GRACE
const next = info.kind === "once" ? null : nextRunAt(info, late ? now : slot)
if (late && info.kind !== "once") yield* recordMissed(info, slot, now)
```

A late tick therefore runs the claimed occurrence once, shows exactly what it skipped, and resumes on
schedule from the present. A one-time schedule keeps its existing behaviour: it runs late rather than being
silently discarded, then disables itself.

### 4.3 Interface — `packages/app/src/scheduler/dashboard.tsx`

`RunStatusPill` gained a `Missed` label, and the two status label helpers were converted to `Match` so the
new member is handled exhaustively instead of falling through to "Interrupted".

## 5. Verification actually executed

| Command | Where | Result |
| --- | --- | --- |
| `bun test test/schedule-missed.test.ts test/schedule-planning.test.ts test/schedule-knowledge-text.test.ts` | `packages/core` | **26 pass, 0 fail** (6 new) |
| `bun test src/scheduler` | `packages/app` | **13 pass, 0 fail** |
| `bun run generate` | `packages/client` | exit 0; `ScheduleRunStatus` now includes `"missed"` |
| `bun run lint:changed` | repository root | **0 problems**, exit 0 |
| `bun run check` | repository root | **34/34 tasks**, exit 0, 44.6 s |

The new tests cover: an on-time tick records nothing (including a tick inside the grace window); a gap lists
the occurrences it skipped and excludes the claimed slot; the count stops at the limit; cron gaps are
counted in the schedule's own zone; a one-time schedule has no missed occurrences past its instant; and a
gap across the US spring-forward date records each occurrence once with no duplicates.

What these tests do **not** cover: `tick()` itself needs a live database and session runtime, so the wiring
is verified by the type checker and the existing scheduler suites rather than by a new integration test.
No Electron window and no background service were launched for this change.

## 6. Not delivered in this package

The work package's remaining P0 items are untouched, and are recorded here so nothing reads as complete:

| Item | State |
| --- | --- |
| Workflow automation (definitions, steps, dependencies, conditions, checkpoints) | **NOT IMPLEMENTED** — the repository contains no workflow engine at all (`find` for `workflow` returns nothing) |
| Notification framework and background notifications | **NOT IMPLEMENTED** |
| Automatic retry with classification and backoff | **NOT IMPLEMENTED** — only the existing manual retry exists |
| Background execution preferences and service diagnostics UI | **NOT IMPLEMENTED** — the dashboard shows service health, not start/stop/autostart controls |
| Scheduled agents/skills/MCP/UTCP execution | Existing session prompt path only |
| Scenario C (execution after the desktop closes), end to end | **NOT RUN** — see blockers |
| Windows/macOS service lifecycle verification | **NOT RUN** |
| Crash recovery, approval, authentication, revocation scenarios | **NOT RUN** |

## 7. Blockers

| Blocker | Effect |
| --- | --- |
| Every scheduled occurrence dispatches a real agent prompt, which spends the user's AI credits | Scenario C cannot be executed as a production check without either explicit authorization for a paid run or a deterministic fixture provider. The work package itself forbids paid provider verification without authorization. |
| No Electron scheduler harness | Scenarios A–U have no automation; no window was launched here |
| No macOS host | macOS service, LaunchAgent and notification verification are BLOCKED |
| No `gh` CLI or token; repository private | The pull request cannot be opened from this environment |
| GitHub Actions billing condition | CI status unreadable (unchanged) |

## 8. Acceptance status

`PARTIAL`. The scheduled-execution engine is understood and one real defect in it is fixed and tested, but
the work package's mandatory production scenarios — above all execution after Electron exits — have not
been executed, and workflow automation, notifications and retry management do not exist. Reporting
background execution as verified on the strength of this change alone would be false.
