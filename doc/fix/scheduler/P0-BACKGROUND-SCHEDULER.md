# P0 background scheduler: enable, duplicate and schedule presets

Status: partial. This change completes confirmed gaps in the existing scheduler management surface. It does not add a second scheduler, workflow engine, task queue or notification service.

## Reused infrastructure

- `packages/core/src/schedule.ts` owns durable schedule and run persistence, validation, planning and dispatch.
- `packages/core/src/schedule/cron.ts` is the existing five-field cron parser with IANA time zones and DST handling.
- `packages/server/src/schedule-ticker.ts` is the existing server-scoped ten-second ticker.
- `packages/app/src/scheduler/*` is the existing Scheduler screen, dashboard, dialog, history and health UI.
- `packages/schema/src/schedule.ts` and `packages/protocol/src/groups/schedule.ts` are the existing contract and HTTP API.

No schema migration, dependency or background executable was added.

## Implemented behavior

### Enable and disable

`Schedule.UpdateInput` has an optional `enabled` field. The core update path persists it and computes a next run only when the schedule is enabled and not paused. A disabled schedule therefore has no next run and is not claimed by the ticker. `pause` and `resume` also leave a disabled schedule unscheduled, so clearing a pause flag cannot silently reactivate a job.

The Scheduler table menu now offers Enable for disabled recurring schedules and any disabled one-time schedule whose instant is still in the future. It offers Disable for active or paused schedules. Pause and Resume remain separate actions and are hidden once the schedule is disabled.

### Duplicate

Duplicate opens the existing create dialog prefilled from the selected schedule. The copy keeps its project, agent, model and cadence, but drops the server identity, conversation and history and appends `copy` to the title. Nothing is saved until the user confirms, which keeps validation and project authorization on the existing create path.

### Daily, weekly and monthly presets

The cron branch of the create/edit dialog now has a Common schedule selector:

| Preset | Expression |
| --- | --- |
| Every day at 09:00 | `0 9 * * *` |
| Every weekday at 09:00 | `0 9 * * 1-5` |
| Every Monday at 09:00 | `0 9 * * 1` |
| First day of each month at 09:00 | `0 9 1 * *` |

The presets only seed a valid expression in the existing cron field. Users can still enter or edit any supported custom expression. The time zone and next-run calculation remain server-owned.

## Verification

Run from `packages/app`:

```text
bun test src/scheduler/model.test.ts
13 pass, 0 fail, 38 expect() calls
```

Run from `packages/core`:

```text
bun test test/schedule-planning.test.ts
6 pass, 0 fail, 14 expect() calls
```

The new core tests cover derived status, one-time bounds, interval planning, IANA/DST cron planning, monthly advancement and invalid expressions.

Run from each affected package:

```text
packages/app: bun run typecheck  -> 0 errors in 1,781 files
packages/core: bun run typecheck -> 0 errors in 2,150 files
packages/client: bun run generate -> exit 0
```

Root verification:

```text
bun run check
34/34 tasks successful, 0 errors, 4,811 warnings
```

The warnings are pre-existing lint and anti-slop findings; this change adds no lint error.

## Not verified

- No production Electron build or Electron E2E run was performed for this change.
- No execution while the desktop application is closed was exercised in this change.
- macOS was not tested; no macOS host was available.
- Workflow automation, event or conditional triggers, approval management, missed-run policy, crash recovery, notification delivery and duplicate-claim testing were not implemented in this change.
- The UI was typechecked and unit-tested, but no browser or Electron screenshot review was performed.

## Remaining work

The existing scheduler already supports one-time, interval and cron schedules, durable run history, pause/resume/cancel/retry/run-now, health reporting and a scoped ticker. The remaining P0 work is the workflow definition/engine, event and conditional triggers, missed-execution policy, unattended approvals, notification delivery and preferences, crash-recovery evidence, and real Electron/background-service E2E scenarios. Those require separate implementation and verification; this change deliberately does not claim them.
