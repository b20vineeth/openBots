# WP-09 — Task Center (implementation plan)

**Repository:** `D:\app\proj\opencode-dev`
**Date:** 2026-10-28
**Branch / HEAD at authoring:** `main` / `2e70336` (working tree dirty: 71 entries; unrelated WP-02/WP-03/WP-04
and debug-panel changes present and untouched)
**Mode:** Read-only audit plus planning. This document authorises **WP-09.02 … WP-09.06**; it implements
none of them and changes no production file, schema, protocol, test or dependency.
**Package status:** **WP-09 IN PROGRESS** — **WP-09.01 COMPLETE** (this audit and plan), **WP-09.02 COMPLETE**
(the contract and its tests, [WP-09-02.md](../evidence/WP-09-02.md)), **WP-09.03 COMPLETE** (the live lifecycle
integration, [WP-09-03.md](../evidence/WP-09-03.md)), **WP-09.04 COMPLETE** (the `task.list` endpoint and the
Task Center screen, [WP-09-04.md](../evidence/WP-09-04.md)), **WP-09.05 COMPLETE** (the focused regression
suite and its measurements, [WP-09-05.md](../evidence/WP-09-05.md)), **WP-09.06 BLOCKED** — the Electron run
could not open the screen (**M-9**, §10.10, [WP-09-06.md](../evidence/WP-09-06.md)). **WP-09.M9 PARTIAL** — both
navigation defects are fixed and the screen now opens with `/server/:key/tasks` restored across reload
([WP-09-M9.md](../evidence/WP-09-M9.md)), but the first runtime open exposed **M-10** (`task.list` 500,
§10.10) and the overview entry point stays unverifiable (**M-11**). **M-10 RESOLVED** by WP-09.M10
([WP-09-M10.md](../evidence/WP-09-M10.md)): `/api/task` answers 200 with real rows in the app. WP-09.06 has
not been re-run, so the package stays IN PROGRESS. No decision gate applies to WP-09.
**Evidence:** [WP-09-01.md](../evidence/WP-09-01.md), [WP-09-02.md](../evidence/WP-09-02.md),
[WP-09-03.md](../evidence/WP-09-03.md), [WP-09-04.md](../evidence/WP-09-04.md),
[WP-09-05.md](../evidence/WP-09-05.md)

---

## 1. Scope

### 1.1 In scope

1. One **read-only task projection** over existing orchestration: sessions, execution claims, background
   jobs, shells, subagent child sessions.
2. One **Task Center screen** that lists active, failed and recently completed work, shows status and
   progress, and opens the related conversation.
3. Cancellation **only** through the one path that exists and terminates work (`session.interrupt`). Shell
   rows get no cancel action because no existing path kills an `sh` process (M-6, D-WP09-4).
4. Focused tests and one Electron runtime verification.

### 1.2 Out of scope (non-goals)

1. A second scheduler, queue, worker or retry engine. WP-09 aggregates; it never starts, retries or
   reschedules execution.
2. Retry. The implementation plan (§WP-09.3) offers retry only where the existing prompt/admission path
   is idempotent; nothing in this tree makes a completed turn idempotent, so retry is **omitted** rather
   than invented.
3. A durable `task` table. The projection is derived; it is not a new event-sourced aggregate.
4. Cross-project rows by default: no row from another project appears unless the user selects
   "All projects" explicitly.
5. The notification inbox (WP-08, blocked on **D-06**), a persistent task history, native OS
   notifications, and task-level permissions beyond the existing server/location authorization.
6. A parent/child tree view (WP-12). WP-09 renders a flat list with a conversation association.
7. Any new theme token. The semantic state roles WP-09 needs already exist (§7.5).

---

## 2. Prerequisite verification

| Prerequisite | Source read | Result |
| --- | --- | --- |
| Master timeline exists and classifies WP-09 | [MASTER-IMPLEMENTATION-TIMELINE.md](./MASTER-IMPLEMENTATION-TIMELINE.md) §2, §3 | ✅ WP-09 listed **PENDING**, "no decision gate", next step "plan and build the read model + virtualized panel over existing orchestration" |
| Planning queue entry | [PLANNING-QUEUE.md](./PLANNING-QUEUE.md) §1, §2 "WP-09 — Task center" | ✅ objective, P1, 6–9 d, no approval, expected plan path `doc/fix/planning/WP-09-PLAN.md` |
| WP-03 baseline exists and is **classified** | [WP-03-04.md](../evidence/WP-03-04.md) §3–§5, `doc/fix/baseline/2e70336124b1/summary.json` | ✅ **classified, package not closed.** 32/32 targets at `2e70336`: 25 pass / 7 fail, 15,470 cases (14,190 pass / 93 fail / 1,187 skip). §4 triage attributes 37 failures to the environment with probes and records 56 as **diagnosed `UNOWNED`**; §5 records that 1,187 skips carry no reason in junit. `summary.json` re-read for this audit: totals match exactly, 2 consistency warnings, 0 allowlist entries |
| WP-03 closure gate | [WP-03-05.md](../evidence/WP-03-05.md), timeline §3 WP-03 row | ⚠️ WP-03 **IN PROGRESS** (5/5 subtasks, package gate open: 56 unowned defects, skip reasons unrecorded). This is a **recorded residual, not a WP-09 blocker**: WP-09 depends on the baseline existing so it does not chase known noise, and it does |
| WP-09 requirements | [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) §"WP-09 — Task center" (outcome + 4 steps + acceptance), OB-009 row | ✅ read verbatim. The acceptance text ("two concurrent agents and one build are visible and independently cancellable; rows survive reload; clicking a row opens its session or terminal") is carried into §8 **with one recorded caveat**: the build's *cancellation* has no existing kill path (M-6), so WP-09.06 reports it as not met rather than claiming it |
| Decisions | [DECISION-REGISTER.md](./DECISION-REGISTER.md) | ✅ none gate WP-09. **D-06** gates WP-08's persistence only; WP-09 supplies WP-08's navigation targets (one-way) |

**Blockers: none.** Two facts are recorded rather than resolved: WP-03's package gate is still open, and
the tree is dirty at `2e70336` (the timeline's `d158a4b` reference is now historical).

---

## 3. Audit of existing infrastructure

Everything below was read in this tree. Line references are to the files as they exist now.

### 3.1 Agent execution lifecycle — **exists, reusable**

| Component | Path | What it already provides |
| --- | --- | --- |
| Run coordinator | `packages/core/src/session/run-coordinator.ts` | One busy period per key; different sessions run concurrently; `active`, `isActive`, `interrupt`, `awaitIdle` |
| Execution service | `packages/core/src/session/execution.ts` | Process-global, Session-ID based. Publishes `session.execution.started` with a **write-ahead claim on the same transaction** (`claimOnCommit`), and settles exactly one terminal per busy period: `succeeded` (releases claim), `interrupted` (releases unless `reason === "shutdown"`; also calls `jobs.cancel(sessionID)`, which only matches a job keyed by that session ID), `failed` (releases, carries `SessionError`) |
| Runner | `packages/core/src/session/runner/` | One explicit `llm.stream` per step, reloaded history, no in-memory tool loop |
| Durable claim | `packages/core/src/session/store.ts:70,230` | `claim`/`release`/`listSuspended`; the claim's timestamp is `session_v2.time_suspended` (`packages/core/src/session/sql.ts:71`), with `resume_attempts` |
| Crash recovery | `packages/core/src/session/execution/restart.ts` | Resumes claimed top-level sessions at boot, terminalizes after `maxAttempts` (default 10) with a `RESUME_EXHAUSTED` failure |
| Idle projection | `packages/core/src/session/projector.ts:419` (`projectIdle`) | Writes `session_v2.idle_outcome` and `time_idle` durably |

**Consequence for WP-09:** the durable spine of a task — start claim, terminal outcome, error — already
exists. WP-09 reads it and adds no lifecycle.

### 3.2 Session status and progress events — **exists, reusable**

- `packages/schema/src/session-event.ts` defines the durable lifecycle (`session.execution.started`,
  `.succeeded`, `.failed` with `SessionError`, `.interrupted` with `reason: "user" | "shutdown"`), the
  inbox events, `session.shell.started/ended`, and per-step/tool events (`session.step.*`,
  `session.tool.called/progress/success/failed`). Every payload carries `created` (epoch ms) — the only
  per-run start timestamp the wire currently exposes.
- `packages/schema/src/session.ts:33` (`Session.Info`) carries `outcome: "succeeded" | "failed" |
  "interrupted"`, `time.idle`, `time.updated`, `projectID`, `projectV2ID`, `parentID`, `agent`, `model`,
  `title`.
- `GET /api/session/active` (`packages/protocol/src/groups/session.ts:218`) returns
  `{ data: Record<Session.ID, { type: "running" }> }` from `SessionExecution.active` — **this process
  only**, foreground drains only, no elapsed time, no progress.
- The client already maintains all of it live: `packages/client/src/solid/data.ts` — `handleEvent`
  (`session.active` hydration at :636, execution lifecycle at :1061–1109, `shell.created/exited/deleted`),
  `status()` (:1424), `active()` (:1428), `family()` (:1406).

**Consequence:** status and progress are event-driven already. A Task Center must not add a timer or poll.

### 3.3 Subagent execution — **exists, reusable**

- `packages/core/src/tool/plugin/subagent.ts` creates a **child session** (`parentID`), reports
  `context.progress({ sessionID, status: "running" })`, admits the prompt through the normal path, then
  registers a `Job` keyed by the **child session ID**.
- `packages/core/src/session/subagent-job.ts` owns the job and its completion observer; on completion
  `SubagentCompletion.deliver` writes a synthetic message with `metadata.source === "subagent"` and
  `metadata.childID`.
- The child runs its own execution (own claim, own lifecycle events), so a subagent is simultaneously a
  `Session.Info` row **and** a `Job.Info` row with `type: "subagent"`.

**Consequence:** a subagent is a first-class task *because it is a child session*; WP-09 must key it by
the child session ID and must never list it twice (§6.4).

### 3.4 Background tasks — **exists, process-local, partly exposed**

- `packages/core/src/job.ts` is the registry: `Info { id, type, title, status: running | completed |
  error | cancelled, started_at, completed_at?, output?, error?, metadata?, notificationID? }`;
  `Recovery` is `{ kind: "shell", sessionID, shellID, command }` or `{ kind: "subagent",
  parentSessionID, childSessionID, agent, description }`.
- Interface (`job.ts:127–140`): `get`, `start`, `wait`, `block`, `background`, `backgroundAll`,
  `cancel`, `pendingBackground`, `runningBackground`, `completeBackground`. **There is no `list`.**
- Durability is partial by design: `Job.background` assigns a `notificationID` for recoverable jobs and
  `persistBackground` writes `job.background/<notificationID>` to KV (`status`, `output`, `error`);
  `settle` persists `completed`/`error` (a `cancelled` job persists through `cancel` instead), and
  `completeBackground` deletes the record once the notification is admitted. `COMPLETED_LIMIT = 25` bounds
  only the in-memory consumed history. `Shell.list()` returns **running commands only**
  (`packages/core/src/shell.ts:187–191`), so completed shells exist only as completion messages.
- Shell side: `packages/core/src/tool/plugin/shell.ts:239` starts a `Job` for every shell (foreground or
  backgrounded) and `notifyWhenDone` writes a synthetic completion message with
  `metadata.source === "shell"`, `shellID`, `jobID` and the job state.
- Exposed today: `GET /api/shell` (`shell.list`), `GET /api/shell/:id`, `GET /api/shell/:id/output`,
  `DELETE /api/shell/:id`, and the `shell.*` ephemeral events. `Shell.Info` carries `status: running |
  exited | timeout | killed`, `command`, `cwd`, `pid`, `exit`, `signal`, `metadata` (the tool stores
  `sessionID`), and `time.started` / `time.completed`.

**Consequence:** shells are listable **today** through a public endpoint; jobs are not. The task
projection can cover shells without new transport, but a job-status row (e.g. `error` vs `cancelled` for
a backgrounded shell) needs a read accessor on the existing registry.

### 3.5 PTY and terminal operations — **exists, not task-shaped**

- `packages/schema/src/pty.ts`: `Pty.Info { id, title, command, args, cwd, status: running | exited, pid,
  exitCode? }`; `packages/protocol/src/groups/pty.ts:25` `GET /api/pty` (location-scoped, includes exited
  sessions retained until removal).
- `packages/schema/src/persistent-pty.ts`: `PersistentPty.Info` adds `sessionID`, `foregroundProcess`,
  `size`, `output`; `GET /api/experimental/session/:sessionID/terminal` lists per session.
- **The desktop app does not use persistent PTYs.** Its terminals are client-owned tabs
  (`packages/gui-extensions/src/terminal/{model,state,tab}.tsx`) addressing the raw `pty` API
  (`packages/gui-extensions/src/terminal/terminal.tsx:269,604`), and `LocalPTY` state is persisted in
  app storage, not on the server.
- `Pty.Info` has **no** session association and no metadata, so an open terminal cannot be attributed to
  a conversation.

**Consequence:** a PTY is a shell surface, not a unit of work. Listing every open terminal as a "running
task" would be noise, and cancelling one deletes the user's terminal. **Decision D-WP09-1 (§9): terminals
are not task rows in v1.** The projection keeps the type open for a later, association-first addition.

### 3.6 Notification and inbox infrastructure — **exists, two different things**

| Mechanism | Path | Shape | Relevance |
| --- | --- | --- | --- |
| Session inbox | `packages/schema/src/session-inbox.ts`, `packages/core/src/session/inbox.ts`, `GET /api/session/:id/inbox` | Durable queued/steered work, `delivery: "steer" \| "queue"`, `session.inbox.enqueued/delivered/cancelled` | **Reusable as task progress**: a queued/steering item proves work is waiting on the session |
| Completion notifications | `packages/app/src/shell/notifications/notification.tsx`, `coordinator.ts` | Client-side, focus-aware toasts + server-derived unread (`time.idle` > `time.viewed`), Web Locks focus coordination | Navigation precedent only (`openNotificationSession`). **No persistent inbox** — that is WP-08 / D-06 |
| Job notification markers | `job.background/<notificationID>` in KV | Recoverable background work awaiting admission | Not a task list; deleted on consumption |

**Consequence:** WP-09 must not build its history on the notifier, and must not depend on D-06.

### 3.7 Cancellation and failure handling — **exists, uneven by task type**

| Task kind | Cancel path today | Gap |
| --- | --- | --- |
| Conversation turn | `POST /api/session/:id/interrupt[?resume=true]` → `SessionExecution.interrupt(sessionID, "user")`; the terminal releases the claim and `jobs.cancel(sessionID)` runs | None for the turn itself. It does **not** stop that session's backgrounded shells or subagents: subagent jobs are keyed by the **child** session ID and shell jobs by the **shell** ID, so neither matches the parent session ID |
| Subagent | The same endpoint with the **child** session ID: its execution settles as `interrupted` and `jobs.cancel(childSessionID)` reaches the subagent job | None |
| Background shell | **None that terminates the process.** `DELETE /api/shell/:id` → `Shell.remove` → `removeCommand` (`packages/core/src/shell.ts:167–182`) deletes the registry entry, interrupts the timeout fiber, unlinks the capture file and publishes `Exited{status:"killed"}` + `Deleted`, but it never interrupts the scoped spawn fiber (`shell.ts:302–310`), which holds the process until the child exits. `Job.cancel` is Core-internal and also does not signal the process | **The gap is the kill, not the endpoint.** A shell row cannot honestly offer "Cancel" in v1 |
| Terminal | `DELETE /api/pty/:id` → `Pty.removeSession` → `teardown`, which calls `session.process.kill()` (`packages/core/src/pty.ts:117–124`) | Terminal *is* killable, but it is not a task row (D-WP09-1), so WP-09 does not expose it |

Failure evidence: `SessionError.Error { type, message, status?, response?, retryAfterMs? }` is carried on
`session.execution.failed`, mirrored onto the client's `idle` message, and stored per session only as
`idle_outcome` (no error text) — so an **error summary is not in any list read model**.

### 3.8 Project and conversation association — **exists**

- `Session.Info` carries `projectID`, `projectV2ID`, `parentID`, `location.{directory, workspaceID}`,
  and `session.list` filters by `project`, `projectV2`, `parentID`, `archived`, `search`
  (`packages/schema/src/session.ts:55`).
- `Shell.Info.metadata.sessionID` (written by `packages/core/src/tool/plugin/shell.ts:211`) associates a
  shell with its conversation; `cwd` gives the project directory.
- Jobs carry `recovery.parentSessionID` / `childSessionID` (subagent) or `sessionID` (shell).
- Project rows come from `GET /api/project/projectV2` and `packages/app/src/project-first/*`.

**Consequence:** project isolation is enforceable server-side by filtering sessions and jobs through
their session's `projectV2ID`; a shell whose `sessionID` is unknown cannot be placed and is omitted.

### 3.9 What must not be duplicated

WP-09 must not reimplement `SessionRunCoordinator`, `SessionExecution`, `SessionRunner`, `SessionInbox`,
`Job`, `Shell`, `Pty`, the notifier or the SQL projector. The only new code is a **read model** (one
query service), a **contract**, an **endpoint**, and a **screen**.

---

## 4. Reusable components (exact paths)

| Role in Task Center | Reuse | Path |
| --- | --- | --- |
| Task existence + state for agent work | `Session.Info.outcome` + `time.idle` | `packages/schema/src/session.ts:33` |
| Start time of a running turn | claim timestamp `time_suspended` (not yet exposed — M-2) | `packages/core/src/session/sql.ts:71`, `store.ts:230` |
| Live ownership ("is it running here?") | `SessionExecution.active` / `isActive` | `packages/core/src/session/execution.ts:24` |
| Terminal error text | `SessionError.Error` on `session.execution.failed`; `idle` message error | `packages/schema/src/session-error.ts`, `packages/schema/src/session-message.ts` (`Idle`) |
| Subagent identity | child session `parentID` + `Job` `kind: "subagent"` | `packages/core/src/tool/plugin/subagent.ts`, `packages/core/src/session/subagent-job.ts` |
| Background shell identity/status | `Shell.Info` + `shell.list` | `packages/schema/src/shell.ts`, `packages/protocol/src/groups/shell.ts:10` |
| Job status detail (error vs cancelled) | existing registry (needs one read accessor — M-3) | `packages/core/src/job.ts:127` |
| Queued/steering work per session | `session.inbox.list` | `packages/protocol/src/groups/session.ts:554` |
| Live client state + event patching | `Data` store: `status()`, `active()`, `family()`, `shell.listBySession()`, `handleEvent` | `packages/client/src/solid/data.ts:1061,1406,1424,1899` |
| Existing per-session "running work" derivation (tested) | `createSessionBackground` — dedupes shells/subagents, honours completion markers, distinguishes blocking vs backgrounded | `packages/app/src/session/requests/background.ts`; tests `packages/app/test-browser/session-background.test.ts` |
| Existing running-work UI (row/label/overflow pattern) | `SessionRunningMenu` | `packages/app/src/session/header/session-running-menu.tsx` |
| Background task type for the extension SDK | `BackgroundTask` (`shell` \| `subagent`, id, label, agent) | `packages/gui-extensions/src/sdk/host-apis.ts:527` |
| Screen shell, routing and lazy loading | `AppRoutes`, `ProjectOverview` layout, `sessionHref` | `packages/app/src/shell/routes/routes.tsx`, `packages/app/src/project-first/overview.tsx`, `packages/app/src/shell/routes/session.ts` |
| Status colours | `var(--v2-state-fg-success \| warning \| danger)` as used for tool status | `packages/openbots/ui/src/theme/v2/mapping.ts:68–76,136–144`; precedent `packages/session-ui/src/tools/tool-renderer.tsx:256–258` |
| Semantic text/surface tokens | `text-text-strong/weak/weaker`, `background-base/strong/stronger`, `border-border-weak-base/base` | `packages/openbots/ui/src/styles/tailwind/colors.css:64–80,104–114` |

---

## 5. Missing capabilities (exact)

| # | Missing | Evidence | Consequence if not addressed |
| --- | --- | --- | --- |
| **M-1** | No task contract or read model | `packages/schema/src/` has no task schema; `packages/protocol/src/groups/` has no task group; `packages/server/src/handlers/` has no task handler | Each client would re-derive rows with different rules |
| **M-2** | Running start time not exposed | `session_v2.time_suspended` exists (`sql.ts:71`, written by `SessionStore.claim` at `store.ts:230`) but the row mapper `fromRow` (`packages/core/src/session/info.ts:12`) does not map it, and `Session.Info` has no `started` field | "Running for 4 m" is impossible from any endpoint; elapsed would have to be guessed from `time.updated`, which is wrong for idle-but-claimed sessions |
| **M-3** | `Job` cannot be enumerated | `packages/core/src/job.ts:127–140`: `get`, `start`, `wait`, `block`, `background`, `backgroundAll`, `cancel`, `pendingBackground`, `runningBackground`, `completeBackground` — no `list` | Background jobs are invisible to a projection; `runningBackground` returns only *recoverable, backgrounded, running* work and `pendingBackground` only the durable KV records |
| **M-4** | No list-level error summary | `Session.Info` has `outcome` but no error; `session.list` returns it; the error lives on the `idle` message and the failure event | A failed row cannot explain itself without an N+1 message read per row |
| **M-5** | No claim/unknown state over the wire | `session.active` reflects only this process's foreground drains; `listSuspended` (`store.ts:219`) is Core-only and has no endpoint | The `unknown` state (turn orphaned by a crash) cannot be represented |
| **M-6** | No kill path for a running shell command | `Shell.remove` discards the entry, capture file and observers but leaves the process running (`packages/core/src/shell.ts:167–187` vs the scoped spawn at `:302–310`); `Job.cancel` is Core-internal and does not signal it either. `Pty.remove` is the only kill in the tree (`packages/core/src/pty.ts:117–124`) | A shell row's "Cancel" would stop tracking and delete the log while the build keeps running. WP-09 must withhold that action (D-WP09-4) instead of shipping a cancel that lies |
| **M-7** | No durable task history | Completion history beyond the last `idle_outcome` exists only as `idle` messages and job records that are deleted on notification | "Recent completed" must be bounded and derived, not promised as a log |
| **M-8** | No session association for interactive PTYs | `Pty.Info` has no `sessionID`/metadata; the app owns terminals client-side | Terminal rows cannot be attributed to a conversation (D-WP09-1 excludes them) |

M-1 … M-5 are addressed by WP-09.02/WP-09.03. M-6 is recorded and **withheld** rather than worked around
(D-WP09-4): WP-09 offers no shell cancel. M-7 and M-8 are recorded limitations, not defects to fix here.

---

## 6. Task projection contract (design)

### 6.1 Types

| Type | Source of identity | One row per |
| --- | --- | --- |
| `conversation` | root session ID (`parentID === undefined`) | running or most recent turn of that session |
| `subagent` | child session ID (`parentID !== undefined`) | that child's current or most recent run |
| `shell` | `Shell.ID` (`sh_…`) | that shell process |

No other types in v1 (D-WP09-1). `MCP` calls, compactions and individual tool calls are **progress**, not
rows: they are nested inside a conversation row and already rendered by the session timeline.

> **Superseded in part by WP-09.02** ([WP-09-02.md](../evidence/WP-09-02.md) §5). The shipped contract adds a
> fourth read-only type, `terminal` (target only, never an action), a sixth state, `queued`, a native-ID
> identity instead of `${type}:${nativeID}`, flat `conversationID`/`parentTaskID` instead of a nested
> `conversation` object, no `source` field, and actions derived from an explicit `owned` input. §6.3–§6.7's
> mapping, dedupe, update, retention and permission rules are otherwise implemented as written.

### 6.2 Row

```ts
Task.Row = {
  id: string                 // `${type}:${nativeID}` — stable across updates
  type: "conversation" | "subagent" | "shell"
  title: string              // session title / subagent description / command (one line, clamped)
  projectID: Project.ID
  projectV2ID?: ProjectV2.ID
  conversation?: { sessionID: Session.ID; parentID?: Session.ID; title?: string }
  state: "running" | "completed" | "failed" | "cancelled" | "unknown"
  startedAt: number
  completedAt?: number
  progress?: { kind: "step" | "tool" | "queued"; label: string; at: number }
  error?: { type: string; message: string }
  target: { kind: "session"; sessionID: Session.ID } | { kind: "shell"; shellID: Shell.ID }
  actions: { open: boolean; cancel: boolean }
  source: "session" | "job" | "shell"
}

Task.Snapshot = { at: number; rows: Task.Row[]; truncated: boolean }
```

`progress.kind === "queued"` is derived from the session inbox (a `queue`-delivery item exists while the
session is busy). There is no percentage anywhere: no layer in this tree measures task completion.

### 6.3 State mapping (exhaustive)

| Evidence | State |
| --- | --- |
| Session is in `SessionExecution.active` | `running` |
| Claim present (`time_suspended != null`) **and** not active **and** no terminal after the claim | `unknown` (orphaned; recovery will resolve it) |
| `Session.Info.outcome === "succeeded"` | `completed` |
| `Session.Info.outcome === "failed"` | `failed` (+ `error` from the last `idle` message) |
| `Session.Info.outcome === "interrupted"` | `cancelled` (user stop and shutdown both project as `interrupted`; the projection says "cancelled", never "crashed") |
| `Job.Info.status === "running"` (backgrounded shell or subagent) | `running` |
| `Job.Info.status === "completed"` / `"error"` / `"cancelled"` | `completed` / `failed` / `cancelled` |
| `Shell.Info.status === "running"` (the only shell state `shell.list` returns) | `running` |
| `Shell.Info.status === "exited"` and `exit === 0` (from the exit event, client-local) | `completed` |
| `Shell.Info.status === "exited"` and `exit !== 0` (from the exit event, client-local) | `failed` |
| `Shell.Info.status === "timeout"` (from the exit event, client-local) | `failed` (`error.message = "timed out"`) |
| `Shell.Info.status === "killed"` (from the exit event, client-local) | `cancelled` |
| A row whose source disappeared without a terminal (`session.deleted`, `shell.deleted`, job dropped) | removed, not `unknown` |

**Precedence** when sources disagree: durable session outcome > job status > shell status > live
ownership. Live ownership only ever adds `running`, never overrides a durable terminal.

**Shell rows are live-only.** `Shell.list()` returns running commands only (`shell.ts:187–191`), so the
snapshot can never contain a finished shell. A shell row becomes terminal when its exit event arrives and is
then client-local: it is not part of a later snapshot, and a reload drops it. "Recent" therefore lists
conversations and subagents; the durable record of a finished command is already the session timeline's
completion message, which WP-09 does not duplicate.

### 6.4 Deduplication

1. **Type from the session, not from the reporter.** A session with `parentID` is a `subagent` row; a
   session without one is a `conversation` row. The same session can never appear as both.
2. **Shell identity is the shell ID.** Two tool parts may reference one shell; the part ID is progress
   metadata only and never a row key.
3. **Subagent reported twice** (job + child session + tool part) collapses on `subagent:<childID>`; the
   child session's own lifecycle is the authority.
4. **Replayed events are idempotent**: applying the same terminal twice yields the same row.
5. **A second run of the same session** (a new `startedAt` after a terminal) replaces the row in place.
   The list holds the latest generation per key, not a per-turn log (M-7).

A row is never created from a tool part alone, a completion notification alone, or an unowned shell
without `metadata.sessionID` (it could not be placed in a project).

### 6.5 Update

- The screen seeds from one `Task.Snapshot` on mount and on explicit Refresh.
- Between snapshots, the existing server event stream patches rows: `session.execution.*`,
  `session.inbox.*`, `shell.created/exited/deleted`, `session.created/renamed/moved/deleted`.
- Terminal states are **sticky** for a generation: a late `running` event for the same `startedAt` is
  ignored; a newer `startedAt` starts a new generation.
- No timer, no interval refetch, no websocket of its own.

### 6.6 Retention and removal

- Terminal rows are retained per project: **25 completed**, **25 failed/cancelled**, and every `running`
  or `unknown` row. Older terminal rows are dropped on snapshot and on eviction. Shell rows are not retained
  past the current page session (§6.3).
- Rows disappear on `session.deleted` / `shell.deleted`, and when a snapshot no longer contains them.
- Nothing is persisted: closing and reopening rebuilds from the same durable sources, which is what makes
  "rows survive reload" true without a new table.

### 6.7 Actions and permissions

| Action | Available when | Executes | Permission |
| --- | --- | --- | --- |
| `open` | `target.kind === "session"` (always for conversation/subagent; for a shell, its `metadata.sessionID`) | existing route `/server/:serverKey/session/:id` | existing |
| `cancel` | state `running`, the row is owned by this server process, **and** the type is `conversation` or `subagent` | `POST /api/session/:id/interrupt` on the row's own session (the child session for a subagent) | existing server/location authorization; no new permission rule |
| `cancel` for `shell` | **never in v1** (M-6, D-WP09-4) | — | withheld, not faked |
| `retry` | never | — | omitted (§1.2) |

Interrupting a conversation does not stop its backgrounded shells or subagents (§3.7), so the per-row action is
what makes the rows independently cancellable — and a shell row has no cancellable action until a kill path
exists.

`actions.open` / `actions.cancel` are computed **server-side** (only the server knows ownership) and are
never inferred in the renderer. A disabled action carries no tooltip promise it cannot keep.

---

## 7. UI design

### 7.1 Entry and route

- Route: `/server/:serverKey/tasks`, added beside `/settings` in `packages/app/src/shell/routes/routes.tsx`
  as a lazy screen with a preload entry.
- Query: `?project=<projectV2ID>`; the screen defaults to the project of the last routed session, else
  the most recent project, and lists **one project** by default.
- Entry points in v1: the command palette (`packages/app/src/shell/commands/`) and a "Tasks" link on the
  project overview (`packages/app/src/project-first/overview.tsx`). A sidebar footer row is **D-WP09-2**.
- Scope switch: a single `<Select>` in the screen header (`This project` / `All projects`). Choosing
  "All projects" is the only way cross-project rows appear, and the choice is explicit, as the plan
  requires.

### 7.2 Layout — one vertical scroll, no tabs, no right sidebar

```text
┌ Tasks ────────────────────────────────────────────────────────────────┐
│ [ Project ▾ ]        2 running · 1 failed · 4 recent    Updated 12 s  ⟳ │
├─ Active ──────────────────────────────────────────────────────────────┤
│ ● Build the release        Conversation · vitest      running  4 m 12 s │
│ ● Explore repo structure   Subagent · explore         running     58 s │
│ ○ Recover after restart    Conversation · main        unknown    —      │
├─ Failed ──────────────────────────────────────────────────────────────┤
│ ! Update checklist         Conversation · docs        3 m ago           │
│   Expected 4 sections, received 3                                       │
├─ Recent ──────────────────────────────────────────────────────────────┤
│ ✓ Fix failing test         Conversation · main        12 m ago          │
└───────────────────────────────────────────────────────────────────────┘
```

- Three stacked sections — **Active**, **Failed**, **Recent** — with counts in the header. No horizontal
  tabs, so no ARIA tablist and no hidden panels.
- A single visible list; section headers are sticky within the scroll container.
- The header carries the scope select, the counts, the snapshot freshness and Refresh. Freshness is a
  timestamp, not a countdown, and nothing refreshes on a timer.

### 7.3 Row anatomy

1. State glyph: filled dot (`running`), hollow dot (`unknown`), check (`completed`), warning (`failed`),
   slash (`cancelled`).
2. Title (`text-text-strong`, one line, ellipsis, `title` attribute for the full value).
3. Type + conversation (`text-text-weak`), e.g. `Subagent · explore · Build the release`.
4. State word, then a relative time (`4 m 12 s`, `12 m ago`) — elapsed for running rows, age for terminal.
5. Error summary on failed rows: one clamped line, full text in the row menu.
6. Overflow menu: `Open conversation`, `Cancel` (present only when `actions.cancel` is true, and the menu
   item is absent rather than disabled-and-explained for types that cannot be cancelled), `Copy error`.
   `Cancel` asks for confirmation and says what actually happens: it stops this run (the existing
   `session.interrupt` semantics).

### 7.4 Responsive

| Width | Behaviour |
| --- | --- |
| `< 768 px` | Two-line rows (title / meta+state), no type column, 44 px minimum row height; header wraps to two lines |
| `768–1279 px` | Title and meta on one line, relative time on the right |
| `≥ 1280 px` | Screen content capped at `max-w-5xl` inside `px-10` like `ProjectOverview`, full row columns |

Empty states per section: "Nothing running", "No failures", "No completed tasks yet". Loading shows the
section skeleton, never a spinner over the whole screen. Failure of the snapshot request shows the
existing inline error pattern with Retry, and keeps the last good rows.

### 7.5 Theme

- Light and dark come from tokens, never from JS colour choices:
  `bg-background-base` for the screen, `bg-background-strong` for rows/cards, `border-border-weak-base`
  for separators, `text-text-strong` / `text-text-weak` / `text-text-weaker` for hierarchy.
- State roles use the existing semantic tokens `var(--v2-state-fg-success)`,
  `var(--v2-state-fg-warning)`, `var(--v2-state-fg-danger)` — the same roles `session-ui`'s tool status
  already uses (`packages/session-ui/src/tools/tool-renderer.tsx:256–258`). `unknown` uses
  `text-text-weaker`; it is a neutral, not a warning.
- **No new token is introduced.** Adding one would require extending the theme schema, defaults,
  resolution and types; the required roles already exist.
- Do **not** copy the `text-text-feedback-*` / `background-feedback-*` classes found in
  `packages/app/src/project-first/sidebar.tsx:507,605,663`: no such utility or token is defined in
  `packages/openbots/ui`, so those classes silently do nothing. WP-09 uses the verified names above.

### 7.6 Prohibitions (from the brief) and how they are met

| Prohibition | How |
| --- | --- |
| No horizontal tabs | Stacked sections + one scope select |
| No right sidebar | The screen is a routed page; no side panel is added |
| No continuous high-frequency polling | One snapshot per mount and per Refresh; live changes arrive on the existing event stream |
| No new task engine | §3.9 |

### 7.7 Accessibility

- The list is a `<ul>`/`<li>` with one focusable action per row; section headers are `<h2>`.
- State is announced as text (`Running`, `Failed`, `Cancelled`, `Unknown`) not by colour alone.
- `Cancel` is a menu item with a confirmation dialog, reachable by keyboard; focus returns to the row.
- Row time text uses `title` with the absolute timestamp.

---

## 8. Implementation split (do not start without authorisation)

Each task must leave the repository green on its own focused checks and must not begin the next.

### WP-09.02 — Task projection contract

**Deliverables**
1. `packages/schema/src/task.ts`: `Task.ID`, `Task.Type`, `Task.State`, `Task.Row`, `Task.Snapshot`,
   `Task.Progress`, `Task.Error`, `Task.Target`, `Task.Actions`, plus pure helpers that make §6.3–§6.6
   executable: `Task.key`, `Task.stateOf` (evidence → state), `Task.merge(previous, next)` (sticky
   terminal, generation replacement), `Task.retain(rows)` (caps and ordering).
2. One export line in `packages/schema/src/index.ts` (`export { Task } from "./task.js"`, matching the
   existing 45 one-line module exports).
3. `packages/schema/test/task.test.ts`: mapping table, precedence, dedupe, generation replacement,
   retention, idempotent replay.

**Acceptance:** every rule in §6.3–§6.6 has a test that fails if the rule is removed; no Core import from
Schema.

**Verification:** `cd packages/schema && bun test test/task.test.ts`; `bun run typecheck:tsc`; `bunx oxlint`
on the touched files.

### WP-09.03 — Task lifecycle integration

**Deliverables**
1. Core read model `packages/core/src/task.ts` exporting `TaskProjection.Service` with one
   `snapshot({ projectV2ID?, projectID?, limit? })` effect. It reads, without writing:
   `SessionStore.list` (project-scoped), the claim timestamp (**M-2**: add a narrow
   `SessionStore.listClaimed()` returning `{ sessionID, startedAt }`, not a widening of `Session.Info`),
   `SessionExecution.active`, the last `idle` message error per listed session (one grouped query over
   `session_message`), `Job` (**M-3**: add a read-only `Job.infos()` accessor over the existing registry),
   and `Shell.list()` for the location.
2. Protocol `packages/protocol/src/groups/task.ts`: `task.list` → `GET /api/experimental/task`, location
   middleware, query `{ projectV2?, project?, limit? }`, success `{ data: Task.Snapshot }`; registered in
   `packages/protocol/src/api.ts` (`LocationGroups`).
3. Server handler `packages/server/src/handlers/task.ts` registered in the server API composition.
4. `bun run generate` from `packages/client` (generated files are never hand-edited).
5. `packages/core/test/task-projection.test.ts`: a real sqlite fixture plus a stub execution/job layer
   proving the state mapping, the `unknown` orphan case, and project isolation.
6. `packages/server/test/task.test.ts`: the endpoint returns rows for one project only, and `cancel`
   permissions are false for work this process does not own.

**Acceptance:** two concurrently running sessions and one background shell appear as three rows with
distinct identities; a session claimed but not owned reports `unknown`; a session in another project is
absent unless requested; `actions.cancel` is false for a shell row and for any row this process does not
own; no write path exists in the projection service.

**Verification:** `cd packages/core && bun test test/task-projection.test.ts` + `bun run typecheck:tsc`;
`cd packages/server && bun test test/task.test.ts` + `bun run typecheck:tsc`; `cd packages/protocol &&
bun run typecheck:tsc`; `cd packages/schema && bun test`.

> **Delivered differently (2026-10-28).** The task's brief scoped WP-09.03 to connecting the existing
> lifecycle events, with no UI and no wire change, so this section is superseded in part. What shipped is
> `packages/core/src/task.ts`: a `TaskProjection` service that consumes one typed bus subscription
> (execution, inbox-enqueue, shell and PTY events), places rows through the stored session and merges them
> with the WP-09.02 rules, exposing `snapshot`/`seed`/`subscribe` with a reference-counted subscription and
> retention on every write, plus 13 tests ([WP-09-03.md](../evidence/WP-09-03.md)). Deliverables 2–4 (the
> `task.list` protocol group, the server handler and `bun run generate`) and 6 (the server endpoint test) are
> **not delivered** and move to WP-09.04; deliverable 1's project-scoped read model is replaced by event
> placement plus `seed`, which also removes the need for the planned `listClaimed`/`Job.infos` accessors and
> the `unknown` orphan case at this layer. Deliverable 5 exists as `test/task-lifecycle.test.ts`. D-WP09-1
> ("terminals are not task rows") was already overridden by WP-09.02's read-only `terminal` type; the
> terminal row still offers no action, so its intent holds.

### WP-09.04 — Task Center UI

**Deliverables**
1. `packages/app/src/task-center/{screen.tsx,model.ts,row.tsx}` — the screen, the snapshot+event model, the
   row. The model seeds once, then patches from `Data` events; it exposes `sections()`, `counts()`,
   `refresh()` and `cancel(row)` (calling the existing interruption endpoint, with confirmation, and only
   when the row's `actions.cancel` is true).
2. Lazy route `/server/:serverKey/tasks` in `packages/app/src/shell/routes/routes.tsx` + `preloadRoute`.
3. Command palette entry and the project-overview link.
4. i18n keys for every string in the existing language files (English authoritative; other locales fall
   back as they already do).
5. A storybook story with fixtures for running/unknown/failed/recent/empty and narrow layout.

**Acceptance:** the screen renders all five states, opens the right conversation, offers `Cancel` only
when the server says it is allowed, shows light and dark correctly, has no horizontal tabs, no right
sidebar and no interval timer.

**Verification:** `cd packages/app && bun test:browser` (focused files); `bun run typecheck:tsc`;
`bunx oxlint`.

### WP-09.05 — Focused tests

**Deliverables**
1. Property/regression tests for identity and merge in `packages/schema/test/task.test.ts` (generation
   replay, duplicate report from three sources, sticky terminal).
2. Projection isolation and retention tests in `packages/core/test/task-projection.test.ts`.
3. UI state matrix in `packages/app/test-browser/task-center.test.ts`: five states, empty sections,
   `Cancel` visibility, error summary clamping, responsive classes at three widths, theme-token classes,
   and "no timer" (advance fake time and assert one request).
4. Endpoint contract hygiene where the repository already enforces it
   (`packages/schema/test/contract-hygiene.test.ts` pattern).

**Acceptance:** the suite fails if a rule, a state, a permission flag or the no-polling guarantee is
removed; tests use the real implementation and fixtures, not duplicated logic.

**Verification:** run each focused suite from its package directory and record counts.

> **Delivered** (2026-10-28, [WP-09-05.md](../evidence/WP-09-05.md)): 68 focused tests, 0 fail, across
> `packages/schema/test/task.test.ts` (21), `packages/core/test/task-lifecycle.test.ts` (16 — the planned
> `task-projection.test.ts` name became the lifecycle suite during WP-09.03),
> `packages/app/test-browser/task-center.test.ts` (15), `task-center-view.test.tsx` (12) and the new
> `task-center-perf.test.ts` (4, with 100/500/1,000-task measurements). The planned
> `contract-hygiene.test.ts` hook was not needed: the generated client's own output check already enforces the
> endpoint's `Task.Snapshot` shape. No production file changed.

### WP-09.06 — Electron runtime verification and closure

**Deliverables**
1. Drive the running dev app (CDP) with **two concurrent agents and one build** (the plan's acceptance),
   plus one deliberately failed run.
2. Verify: three rows at once; cancelling **one agent** leaves the other agent and the build rows running
   and untouched; rows survive a reload and a screen re-entry; clicking a row routes to its conversation;
   both themes; 768 px and 1440 px widths; **no snapshot request over 60 s of idling after the first**; no
   renderer console error and no schema rejection.
3. Report the acceptance clause "one build independently cancellable" as **NOT MET** with reason **M-6**
   (no shell kill path) unless a kill capability was authorised and shipped first. It is not reported as
   met by deleting a registry entry while the build keeps running.
4. Evidence `doc/fix/evidence/WP-09-06.md` with raw measurements, and the closure audit that moves WP-09
   to COMPLETE (or records precisely what remains).

**Acceptance:** every line above is evidenced with a measurement, not an impression; any check that cannot
run is reported as not run, and a clause that cannot be met is reported as not met.

> **Attempted** (2026-10-28, [WP-09-06.md](../evidence/WP-09-06.md)): startup, project-first navigation and a
> real conversation passed (**0** renderer errors, splash 420×260, memory 847.4 MiB / 6 processes), and the
> screen could not be opened at all — deliverable 1 onward is blocked on **M-9** (§10.10). No criterion was
> claimed from a substitute; WP-09 stays IN PROGRESS.

> **M-9 enablement** (2026-10-28, [WP-09-M9.md](../evidence/WP-09-M9.md)): the palette command and the
> route-restore entry are in, and a real Electron run opened `/server/c2lkZWNhcg/tasks` from `Ctrl+K`,
> survived a reload, rendered both themes and returned to a conversation. Criterion 6 is now **PASS** and
> 16, 17, 22 moved to **PASS**; 19 is **PARTIAL**. The snapshot request fails (**M-10**, §10.10), so the
> content rows stay **BLOCKED** and this deliverable is still not complete — the matrix must be re-run after
> M-10.

> **M-10 fix** (2026-10-28, [WP-09-M10.md](../evidence/WP-09-M10.md)): `TaskHandler` resolves its services once
> per group and `SessionStore.node` is published to the handler context. `GET /api/task` answers **200** —
> empty snapshot on a fresh database, four completed conversation rows in the dev app — with **4** HTTP
> regression cases that fail when either half of the fix is removed. The screen now renders content, so the
> WP-09.06 matrix can be re-run; M-11 stays open.

---

## 9. Decisions and open questions

| ID | Question | Recommendation | Owner |
| --- | --- | --- | --- |
| **D-WP09-1** | Are terminals task rows? | **No** in v1: a PTY is a shell surface with no conversation association (M-8) and cancelling one deletes the user's terminal | WP-09.03 author |
| **D-WP09-2** | Sidebar entry point | v1 ships route + palette + project-overview link; a sidebar footer with a running count only after the screen proves useful. **Delivered: all three** — palette entry (runtime-verified in M-9) and the overview link (unreachable with its host screen, **M-11**, §10.10) | WP-09.04 author |
| **D-WP09-3** | "Virtualize it" (plan §WP-09.2) vs bounded sections | **Bound first**: 25 + 25 + all active rows per project. Revisit virtualization only if the caps are raised | WP-09.04 author |
| **D-WP09-4** | What "cancel" means for a background shell | **No cancel action in v1.** No existing path terminates an `sh` process (M-6), and adding one is new execution behaviour that WP-09 does not authorise. The row stays open-only; a kill capability is a separate decision with its own task | WP-09 package owner |
| **D-WP09-5** | Does a task row need a per-turn history? | No. One row per key, latest generation (M-7). A turn log is a new durable aggregate and is out of scope | WP-09 package owner |

---

## 10. Risks, non-goals and honest limits

1. **Completion history is shallow.** Only the latest outcome per session is durable; earlier turns are
   messages. The "Recent" section therefore shows at most one row per session.
2. **Job rows are process-local.** Background shell/subagent rows are absent after a server restart
   unless the durable KV record still exists. The screen must not imply a longer history than exists.
3. **`unknown` is short-lived by design.** Recovery resumes or terminalizes claimed turns at boot, so the
   state is a gap between "claimed" and "settled", not a permanent category.
4. **"Cancelled" conflates a user stop and a shutdown** because `idle_outcome` stores `interrupted` for
   both. WP-09 says "cancelled"; it must not claim to distinguish them.
5. **No percentage progress exists.** `progress` is the last observed step/tool/queue marker; it is a
   label with a timestamp, not a completion ratio.
6. **Cross-project aggregation is explicit only.** A snapshot without a project is a deliberate "All
   projects" request, and the screen shows that scope as a value, never as a silent default.
7. **WP-08 is not unblocked by this.** WP-09 provides navigation targets; the inbox remains gated on D-06.
8. **A build can be shown but not stopped.** The plan's acceptance asks for one build to be independently
   cancellable; no existing path kills an `sh` process (M-6). WP-09.06 reports that clause not met rather
   than shipping a cancel that deletes the log and leaves the process alive.
9. **A finished shell is not a task row.** `shell.list` is running-only, so completed shells appear only as
   the session timeline's completion message. "Recent" covers conversations and subagents.
10. **M-9 is closed; M-10 is resolved; M-11 remains.** `packages/app/src/shell/routes/routes.tsx` registers
    `/server/:serverKey/tasks`; the palette command `tasks.open` (`packages/app/src/task-center/command.tsx`)
    and the project-overview `Tasks` button navigate to it, and
    `acceptedLastActiveUrl` (`packages/desktop/src/renderer/window/route-storage.ts`) now restores that path,
    so a window left on the Task Center reopens there. Opening the screen at runtime showed that
    `GET /api/task` answered **500** on every call — `Error: Service not found: @opencode/SessionStore` inside
    `TaskHandler.list`. WP-09.M10 fixed both halves: the handler now captures `SessionStore` and
    `TaskProjection` once per group like every other group, and `SessionStore.node` is published to the
    handler context in `packages/server/src/routes.ts`. The endpoint answers **200** with real rows in the
    dev app and has a four-case HTTP regression suite (`packages/server/test/task.test.ts`) that fails when
    either half is removed. Separately, nothing navigates to `/server/:key/project/:id`, so the overview's
    button cannot be exercised in the running app (**M-11**, open). Every change is additive or local; none
touches execution, cancellation, projection rules or the protocol.

---

## 11. Traceability

| Item | Covered by |
| --- | --- |
| OB-009 (unified task center) | WP-09.02–WP-09.06 |
| Implementation plan §WP-09.1 (inventory, add only for gaps) | §3, §5 |
| §WP-09.2 (single panel, source, parent-child, timestamps, elapsed, failure reason) | §6.2, §7.2–§7.3; parent-child relation is carried by `conversation.parentID` (the tree is WP-12) |
| §WP-09.3 (cancel via existing interruption; retry only if idempotent) | §3.7, §6.7; retry omitted |
| §WP-09.4 (project isolation; explicit all-projects) | §6.6, §7.1 |
| Acceptance (two agents + one build, independent cancel, survive reload, open target) | WP-09.06 — with the build's cancellation reported **not met** (M-6) until a shell kill path exists |
| WP-08 navigation targets | `Task.Row.target` + `open` action |

---

## 12. Verification performed for this audit

Read-only. No production file, schema, protocol, test, configuration or dependency was modified.

| Check | Method | Result |
| --- | --- | --- |
| Planning sources | read `MASTER-IMPLEMENTATION-TIMELINE.md` (§1–§9), `PLANNING-QUEUE.md` (§0–§2), `OpenBots_Implementation_Plan.md` §WP-09, `DECISION-REGISTER.md` WP-09 rows | consistent as read: WP-09 PENDING (this task then moved it to IN PROGRESS), no decision gate |
| WP-03 baseline | read [WP-03-04.md](../evidence/WP-03-04.md), re-read `doc/fix/baseline/2e70336124b1/summary.json` | 32 targets, 15,470 cases, 93 fail, 1,187 skip, 0 allowlist, 2 warnings — matches the evidence text |
| Execution lifecycle | read `session/execution.ts`, `run-coordinator.ts`, `execution/restart.ts`, `store.ts`, `info.ts`, `projector.ts`, `sql.ts` | claim/terminal/recovery confirmed; `time_suspended` not exposed |
| Job registry | read `job.ts` in full (491 lines) | statuses, recovery kinds, KV durability, absence of `list` confirmed |
| Subagent | read `tool/plugin/subagent.ts`, `session/subagent-job.ts` | child session as identity confirmed |
| Shell/task surface | read `tool/plugin/shell.ts`, `session/shell.ts`, `schema/shell.ts`, `protocol/groups/shell.ts` | `shell.list` exists; completion markers exist |
| PTY | read `schema/pty.ts`, `schema/persistent-pty.ts`, the `pty`/`persistent-pty` protocol endpoint list, `gui-extensions/src/terminal/terminal.tsx` (usage grep) | no session association on `Pty.Info` |
| Client state | read `client/src/solid/data.ts` (store shape, `handleEvent`, selectors) | event-driven status, shells, family, inbox confirmed |
| Existing UI/derivation to reuse | read `app/src/session/requests/background.ts`, `app/src/session/header/session-running-menu.tsx`, `gui-extensions/src/sdk/host-apis.ts`, `app/src/shell/routes/routes.tsx`, `app/src/project-first/{overview,sidebar}.tsx`, `app/src/shell/{shell.tsx,notifications/*}` | reuse paths verified |
| Tokens | read `openbots/ui/src/theme/v2/mapping.ts`, `styles/tailwind/colors.css`, `session-ui/src/tools/tool-renderer.tsx` | state roles exist; `feedback-*` utilities do not (recorded, not fixed) |
| Protocol/schema absence | listed `packages/protocol/src/groups/`, `packages/server/src/handlers/`, `packages/schema/src/` | no task/job group, handler or schema |
| Tree state | `git status --porcelain`, `git log --oneline -4`, `git rev-parse` | `main` @ `2e70336`, 71 dirty entries, nothing staged or changed by this task |

**Not run, and therefore not claimed:** any test suite, typecheck, build, dev server or Electron session.
This task wrote documents only; the first executable verification belongs to WP-09.02.

---

## 13. Preservation and rollback

- No production code, test, schema, protocol, generated client, configuration, dependency or git state was
  changed. Nothing was committed, pushed, reset, stashed, cleaned or checked out.
- The change set of this task is exactly: this file, [WP-09-01.md](../evidence/WP-09-01.md), and the
  WP-09 rows in [MASTER-IMPLEMENTATION-TIMELINE.md](./MASTER-IMPLEMENTATION-TIMELINE.md).
- **Rollback:** delete the two new documents and revert the WP-09 rows in the timeline (summary counts,
  the WP-09 row, §7.2 item 2, the §8 verification row and §10's ledger). Nothing depends on them.
- `PLANNING-QUEUE.md` is deliberately left untouched (the master timeline is the consolidated status
  view); its WP-09 "not yet planned" line is therefore stale by one task, recorded in the evidence file.
