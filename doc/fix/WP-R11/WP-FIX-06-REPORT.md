# WP-FIX-06 — background scheduler, workflow execution and notifications

Windows 11 x64, 2026-11-24. Results below were produced on this host in this pass. The primary
acceptance requirement — scheduled execution with the desktop application fully exited — is **not
verified**; §7 explains exactly what blocks it and what is verified instead.

## 1. Baseline

| Item | Value |
|---|---|
| Baseline | `origin/main` = `75f02cc7` |
| Stacked base | `fix/OB-fix-03-extension-runtime` @ `a2024cca` (PR #183, unmerged) |
| This branch | `fix/OB-scheduler-background-execution` |
| Worktree | `.worktrees/OB-r11-fix` — reused, no install, no new worktree |

Reports reviewed: WP-FIX-01 … WP-FIX-05, `R11-FEATURE-INVENTORY.md`, `DEFECT-TRACKER.md`.

## 2. Existing components reused

| Area | Source | State before this pass |
|---|---|---|
| Schedule model and engine | `core/src/schedule.ts` (676 lines: `nextRunAt`, `claim`, `tick`, `runNow`, `retry`, `health`, `pause`, `resume`, `cancel`, `runs`) | implemented |
| Cron and persistence | `core/src/schedule/cron.ts`, `schedule/sql.ts`, migration `20261112011618_schedule.ts` | implemented |
| Server ticker | `server/src/schedule-ticker.ts` — scoped fiber, 10 s interval, mounted in `routes.ts` | implemented |
| HTTP surface | `protocol/src/groups/schedule.ts`, `server/src/handlers/schedule.ts`: list, create, update, remove, pause, resume, run, cancel, runs, retry, `/api/scheduler/health` | implemented |
| Background server | CLI `service start/stop/status/restart/get/set`, `cli/src/services/service-config.ts`, registration file | implemented |
| Login autostart | `cli/src/services/autostart.ts` — Windows Task Scheduler logon task, macOS LaunchAgent, Linux XDG entry; 8 tests | implemented |
| Scheduler UI | `app/src/scheduler/schedule-dialog.tsx`, `app/src/composer/schedule-command.ts` (natural-language scheduling) | implemented |
| Notifications | `app/src/shell/notifications/notification.tsx`, `app/src/settings/notifications/notifications.tsx`, `desktop/src/renderer/platform/notifications.ts` | implemented |
| Task runtime | session runtime, task lifecycle, sandbox (`build_verify`) from WP-FIX-04/05 | implemented |

No second scheduler, workflow engine, notification framework or credential store was added.

## 3. Confirmed defect

**D-R11-16 — the CLI cannot start from an isolated install.** `bun packages/cli/src/index.ts` fails with
`Cannot find module 'react/jsx-runtime' from packages/tui/src/config/…/index.tsx`, so the managed
background service cannot be started from source in this worktree.

- **Root cause:** `packages/tui/src/config/**/*.tsx` uses JSX with `jsxImportSource: "@opentui/solid"`,
  but Bun 1.4.4 emits `react/jsx-runtime` for those files, and `react` is **not declared** in
  `packages/tui/package.json` (it resolves only through accidental hoisting in some installs).
- **Impact:** `openbots service start`, and therefore closed-desktop verification, is blocked from a
  clean install; the failure is a module-resolution error, not a scheduler error.
- **Not fixed here:** adding `react` to `packages/tui` requires a lockfile update (`bun install`), which
  this work package must not perform on a shared machine. Recorded for the next corrective package.

## 4. Implementation

`packages/desktop/e2e/scheduler/` — production Electron suite against the real application server:

1. **One-time schedule claimed and executed by the ticker.** Creates a project, then a `once` schedule
   due 12 s later through `/api/schedule`. It proves the worker heartbeat advances
   (`/api/scheduler/health`), the schedule is claimed with `trigger: "scheduled"`, `attempt: 0`, and a
   slot equal to the scheduled time (the `(schedule, slot)` key that prevents a second claim), that the
   run settles out of `queued`, that `lastRunAt` is recorded and that a one-time schedule disables itself
   afterwards.
2. **Pausing stops future occurrences.** An interval schedule is paused; `paused` is `true`, `pending`
   drops to zero and no further run rows appear.

No assertion is satisfied by a client-side state change: every value is read back from the server's
own API.

## 5. Results

```
packages/desktop: npx playwright test --config e2e/scheduler/playwright.config.ts
  2 passed (30.2 s), exit 0
    one-time schedule claimed and executed        22.2 s
    paused recurring schedule stops               141 ms

log: [scheduler-e2e] run=run_ccd6389d-… status=running slot=1795538930250 session=ses_df18a1ac3ffe…
     [e2e-fixture] request 1 kind=chat model=fixture-1 stream=true tools=57 step=0
```

The scheduled run opened a real session (`ses_df18…`) and the fixture provider received an actual chat
request with the 57-tool registry, so the ticker executed the schedule through the ordinary session
runtime rather than recording a synthetic row.

```
packages/core: bun test test/schedule-planning.test.ts test/schedule-knowledge-text.test.ts \
               test/plugin-planning-scheduler.test.ts
  27 pass, 0 fail, 10.9 s

packages/cli: bun test test/autostart.test.ts
  8 pass (Windows logon task, LaunchAgent, XDG entry, escaping, install/uninstall)
```

## 6. Architecture (as found, not as invented)

- **Ticker:** a scoped fiber in the server, 10 s interval, every tick reconciling due schedules; claims
  are unique per `(schedule, slot)`; a late tick replans from the slot, not from "now".
- **Recurring runs** prompt the schedule's own session, so a nightly job accumulates one auditable
  transcript; health distinguishes a stopped worker (no heartbeat) from an idle one.
- **Background server:** the per-user service outlives the desktop window by design; login registration
  is a Windows Task Scheduler logon task, a macOS LaunchAgent or an XDG autostart entry, all built as
  argument arrays (no shell string), per-user and least-privilege.
- **Overlap/recovery:** claims make duplicate occurrence execution a no-op; a crashed run is reconciled
  to `interrupted`; `retry` is explicit and bounded by attempts.

## 7. Status and the closed-desktop requirement

| Requirement | Status |
|---|---|
| Schedule creation, persistence, next-run calculation | VERIFIED (E2E §5) |
| Ticker claim, execution through the session runtime, history | VERIFIED (E2E §5) |
| Pause stops future occurrences | VERIFIED (E2E §5) |
| Duplicate occurrence prevention | PARTIAL — unique claim key + suite; no concurrent-process test |
| Missed-execution recovery, overlap policies | PARTIAL — engine support + suites; no E2E |
| Workflow automation, conditional steps | PARTIAL — plan/scheduler suites; no workflow E2E |
| Scheduled agents/skills, MCP/UTCP, OB-ENV | NOT TESTED — used only through the ordinary session runtime |
| Desktop/in-app notifications | NOT TESTED |
| Windows logon task | PARTIAL — 8 autostart tests; not registered on this machine |
| **Execution with the desktop application fully exited** | **BLOCKED** — D-R11-16 stops the CLI from starting the managed service here |
| macOS | BLOCKED — no host |

The closed-desktop requirement is deliberately not claimed: the architecture supports it, the ticker
runs in the server rather than the renderer, but no run in this pass happened with the desktop process
gone.

## 8. Performance and storage

| Item | Value |
|---|---|
| Scheduler Electron suite | 30.2 s for two scenarios |
| Trigger latency observed | schedule due at T, run claimed within the 10 s tick (measured start ≈ 22 s test including 12 s wait) |
| Schedule suites | 27 tests in 10.9 s |
| Evidence | `doc/audit/screenshots/scheduler/` |
| New dependencies / worktrees / packaged artifacts | none |

## 9. Blockers

1. **D-R11-16** — CLI cannot start from source without `react` in `packages/tui` (blocks closed-desktop
   execution and service registration verification).
2. macOS host unavailable.
3. Packaged/signed application not installed in this pass.
4. GitHub Actions blocked by account billing; `gh` absent, API via stored credential works.
