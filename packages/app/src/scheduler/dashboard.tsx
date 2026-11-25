import { For, Show, type ParentProps } from "solid-js"
import { Match } from "effect"
import type { ProjectV2Info, ScheduleHealth, ScheduleInfo, ScheduleRun } from "@openbots/client/promise"
import { Button } from "@openbots/ui/button"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Menu } from "@openbots/ui/menu"
import { LucideIcon, type LucideIconName } from "@/settings/icons"
import {
  activeRun,
  cadence,
  dashboardStats,
  folderName,
  folderOf,
  lastRunLabel,
  nextRunLabel,
  projectNameOf,
  recentRuns,
  runDuration,
  runEntries,
  runTone,
  statusLabel,
  statusOf,
  statusTone,
  upcomingSchedules,
  type RunEntry,
  type Status,
} from "./model"

type Runs = Readonly<Record<string, ReadonlyArray<ScheduleRun>>>

const absoluteTime = (milliseconds: number) =>
  new Date(milliseconds).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })

const triggerLabel = (trigger: ScheduleRun["trigger"]) =>
  Match.value(trigger).pipe(
    Match.when("scheduled", () => "Scheduled"),
    Match.when("manual", () => "Manual"),
    Match.when("retry", () => "Retry"),
    Match.exhaustive,
  )

const runStatusLabel = (status: ScheduleRun["status"]) =>
  Match.value(status).pipe(
    Match.when("succeeded", () => "Succeeded"),
    Match.when("failed", () => "Failed"),
    Match.when("running", () => "Running"),
    Match.when("queued", () => "Queued"),
    Match.when("cancelled", () => "Cancelled"),
    Match.when("missed", () => "Missed"),
    Match.when("interrupted", () => "Interrupted"),
    Match.exhaustive,
  )

function StatusPill(props: { status: Status }) {
  return (
    <span
      class={`inline-flex items-center gap-1.5 rounded-full border border-v2-border-border-muted bg-v2-background-bg-layer-01 px-2 py-1 text-[11px] font-medium ${statusTone(props.status)}`}
    >
      <span class="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {statusLabel(props.status)}
    </span>
  )
}

function RunStatusPill(props: { status: ScheduleRun["status"] }) {
  return (
    <span class={`inline-flex items-center gap-1.5 text-xs font-medium ${runTone(props.status)}`}>
      <span class="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {runStatusLabel(props.status)}
    </span>
  )
}

function Panel(props: ParentProps<{ title: string; hint?: string; action?: () => void; actionLabel?: string }>) {
  return (
    <section class="flex min-w-0 flex-col rounded-xl border border-v2-border-border-muted bg-v2-background-bg-layer-01">
      <header class="flex items-start justify-between gap-3 border-b border-v2-border-border-muted px-4 py-3">
        <div class="min-w-0">
          <h2 class="text-sm font-semibold text-v2-text-text-base">{props.title}</h2>
          <Show when={props.hint}>
            <p class="mt-0.5 text-xs text-v2-text-text-muted">{props.hint}</p>
          </Show>
        </div>
        <Show when={props.action && props.actionLabel}>
          <Button variant="ghost-muted" size="small" onClick={props.action}>
            {props.actionLabel}
          </Button>
        </Show>
      </header>
      {props.children}
    </section>
  )
}

export function SchedulerDashboard(props: {
  schedules: ReadonlyArray<ScheduleInfo>
  projects: ReadonlyArray<ProjectV2Info>
  runs: Runs
  health?: ScheduleHealth
  now: number
  busy?: string
  onEdit: (info: ScheduleInfo) => void
  onDuplicate: (info: ScheduleInfo) => void
  onRun: (info: ScheduleInfo) => void
  onToggle: (info: ScheduleInfo) => void
  onToggleEnabled: (info: ScheduleInfo) => void
  onDelete: (info: ScheduleInfo) => void
  onHistory: (info?: ScheduleInfo) => void
  onRetry: (run: ScheduleRun) => void
}) {
  const stats = () => dashboardStats({ schedules: props.schedules, runs: props.runs, health: props.health })
  const upcoming = () => upcomingSchedules(props.schedules)
  const recent = () => recentRuns(props.schedules, props.runs)
  const failed = () => runEntries(props.schedules, props.runs).filter(({ run }) => run.status === "failed").length

  return (
    <div class="flex flex-col gap-4">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Total schedules" value={stats().total} hint="Saved jobs on this server" icon="calendar" />
        <Metric
          label="Active schedules"
          value={stats().active}
          hint="Enabled and not paused"
          icon="calendar-clock"
          tone="text-[var(--v2-state-fg-success)]"
        />
        <Metric
          label="Running now"
          value={stats().running}
          hint={props.health ? `${props.health.pending} due · ${props.health.tickCount} ticks` : "Service offline"}
          icon="refresh-cw"
          tone="text-[var(--v2-state-fg-warning)]"
        />
        <Metric
          label="Failed runs"
          value={stats().failed}
          hint="In the loaded run history"
          icon="shield-alert"
          tone={failed() > 0 ? "text-[var(--v2-state-fg-danger)]" : undefined}
        />
      </div>

      <ServiceStatus health={props.health} running={stats().running} failed={failed()} now={props.now} />

      <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Upcoming executions" hint="Next slots reported by the scheduler" action={props.onHistory} actionLabel="All history">
          <Show
            when={upcoming().length > 0}
            fallback={<Empty text="No upcoming slots. Active schedules appear here once the service plans a run." />}
          >
            <ul class="divide-y divide-border-weak-base">
              <For each={upcoming()}>
                {(info) => (
                  <li class="flex items-center justify-between gap-4 px-4 py-3">
                    <div class="min-w-0">
                      <button
                        type="button"
                        class="truncate text-left text-sm font-medium text-v2-text-text-base hover:underline"
                        onClick={() => props.onEdit(info)}
                      >
                        {info.title}
                      </button>
                      <p class="mt-0.5 truncate text-xs text-v2-text-text-muted">
                        {projectNameOf(info, props.projects)} · {cadence(info)}
                      </p>
                    </div>
                    <div class="shrink-0 text-right">
                      <div class="text-xs font-medium text-v2-text-text-base">{nextRunLabel(info, props.now)}</div>
                      <Show when={info.nextRunAt !== undefined && info.nextRunAt !== null}>
                        <div class="text-[11px] text-v2-text-text-muted">{absoluteTime(info.nextRunAt!)}</div>
                      </Show>
                    </div>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Panel>

        <Panel title="Recent execution history" hint="Newest attempts across all schedules" action={props.onHistory} actionLabel="View all">
          <Show when={recent().length > 0} fallback={<Empty text="No runs yet. Use Run now or wait for the next scheduled slot." />}>
            <ul class="divide-y divide-border-weak-base">
              <For each={recent().slice(0, 6)}>
                {(entry) => (
                  <li class="flex items-start justify-between gap-3 px-4 py-3">
                    <div class="min-w-0">
                      <div class="flex items-center gap-2">
                        <RunStatusPill status={entry.run.status} />
                        <span class="truncate text-xs text-v2-text-text-muted">{triggerLabel(entry.run.trigger)}</span>
                      </div>
                      <button
                        type="button"
                        class="mt-1 block max-w-full truncate text-left text-sm font-medium text-v2-text-text-base hover:underline"
                        onClick={() => props.onHistory(entry.schedule)}
                      >
                        {entry.schedule.title}
                      </button>
                      <Show when={entry.run.error}>
                        <p class="mt-0.5 line-clamp-1 text-[11px] text-[var(--v2-state-fg-danger)]">{entry.run.error}</p>
                      </Show>
                    </div>
                    <div class="shrink-0 text-right text-[11px] text-v2-text-text-muted">
                      <div>{absoluteTime(entry.run.time.started)}</div>
                      <div class="mt-0.5">{runDuration(entry.run)}</div>
                    </div>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Panel>
      </div>

      <Panel title="Scheduled jobs" hint={`${props.schedules.length} total`}>
        <ScheduleTable
          schedules={props.schedules}
          projects={props.projects}
          runs={props.runs}
          now={props.now}
          busy={props.busy}
          onEdit={props.onEdit}
          onDuplicate={props.onDuplicate}
          onRun={props.onRun}
          onToggle={props.onToggle}
          onToggleEnabled={props.onToggleEnabled}
          onDelete={props.onDelete}
          onHistory={props.onHistory}
        />
      </Panel>
    </div>
  )
}

function Metric(props: { label: string; value: number; hint: string; icon: LucideIconName; tone?: string }) {
  return (
    <div class="rounded-xl border border-v2-border-border-muted bg-v2-background-bg-layer-01 px-4 py-3">
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-medium uppercase tracking-wide text-v2-text-text-muted">{props.label}</span>
        <span class={props.tone ?? "text-v2-text-text-muted"}>
          <LucideIcon name={props.icon} size={16} />
        </span>
      </div>
      <div class="mt-1 text-2xl font-semibold tabular-nums text-v2-text-text-base">{props.value}</div>
      <div class="mt-0.5 text-[11px] text-v2-text-text-muted">{props.hint}</div>
    </div>
  )
}

function ServiceStatus(props: { health?: ScheduleHealth; running: number; failed: number; now: number }) {
  const online = () => props.health !== undefined

  const stale = () => {
    const health = props.health

    return health !== undefined && health.heartbeatAt !== null && props.now - health.heartbeatAt > 60_000
  }

  const tone = () =>
    !online()
      ? "bg-[var(--v2-state-fg-danger)]"
      : stale()
        ? "bg-[var(--v2-state-fg-warning)]"
        : "bg-[var(--v2-state-fg-success)]"

  const heartbeat = () => {
    const health = props.health

    if (!health) return "No heartbeat — the scheduler service is not reachable."

    if (health.heartbeatAt === null) return "Service connected; waiting for the first tick."

    return `Last heartbeat ${absoluteTime(health.heartbeatAt)} (${Math.max(0, Math.round((props.now - health.heartbeatAt) / 1000))} s ago)`
  }

  return (
    <section
      class="flex flex-col gap-3 rounded-xl border border-v2-border-border-muted bg-v2-background-bg-layer-01 px-4 py-3 lg:flex-row lg:items-center lg:justify-between"
      aria-live="polite"
    >
      <div class="flex min-w-0 items-start gap-3">
        <span
          class={`mt-1 size-2.5 shrink-0 rounded-full ${tone()}`}
          aria-hidden="true"
        />
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-sm font-semibold text-v2-text-text-base">
              {!online()
                ? "Background service offline"
                : stale()
                  ? "Background service heartbeat is stale"
                  : "Background service online"}
            </h2>
            <Show when={props.health}>
              {(health) => (
                <span class="rounded-full bg-v2-background-bg-layer-02 px-2 py-0.5 text-[11px] text-v2-text-text-muted">pid {health().pid}</span>
              )}
            </Show>
          </div>
          <p
            class={`mt-0.5 text-xs ${!online() ? "text-[var(--v2-state-fg-danger)]" : stale() ? "text-[var(--v2-state-fg-warning)]" : "text-v2-text-text-muted"}`}
          >
            {heartbeat()}
          </p>
          <p class="mt-0.5 text-[11px] text-v2-text-text-muted">
            {online()
              ? props.failed > 0
                ? `${props.failed} failed attempt${props.failed === 1 ? "" : "s"} in recent history.`
                : "No failed attempts in recent history."
              : "Schedules keep their saved state; execution resumes when the service reconnects."}
          </p>
        </div>
      </div>
      <div class="grid grid-cols-3 gap-4 text-right">
        <Stat label="Running" value={props.health?.active ?? props.running} />
        <Stat label="Due" value={props.health?.pending ?? 0} />
        <Stat label="Ticks" value={props.health?.tickCount ?? 0} />
      </div>
    </section>
  )
}

function Stat(props: { label: string; value: number }) {
  return (
    <div>
      <div class="text-lg font-semibold tabular-nums text-v2-text-text-base">{props.value}</div>
      <div class="text-[10px] uppercase tracking-wide text-v2-text-text-muted">{props.label}</div>
    </div>
  )
}

export function ScheduleTable(props: {
  schedules: ReadonlyArray<ScheduleInfo>
  projects: ReadonlyArray<ProjectV2Info>
  runs: Runs
  now: number
  busy?: string
  onEdit: (info: ScheduleInfo) => void
  onDuplicate: (info: ScheduleInfo) => void
  onRun: (info: ScheduleInfo) => void
  onToggle: (info: ScheduleInfo) => void
  onToggleEnabled: (info: ScheduleInfo) => void
  onDelete: (info: ScheduleInfo) => void
  onHistory: (info: ScheduleInfo) => void
}) {
  return (
    <Show when={props.schedules.length > 0} fallback={<Empty text="No schedules match this view. Create one to get started." />}>
      <ul class="divide-y divide-border-weak-base">
        <For each={props.schedules}>
          {(info) => {
            const pending = () => activeRun(props.runs[info.id])
            const root = () => folderOf(info, props.projects)

            return (
              <li class="px-4 py-3 hover:bg-v2-background-bg-layer-02">
                <div class="flex flex-wrap items-start gap-x-4 gap-y-3">
                  <div class="min-w-0 flex-1 basis-64">
                    <div class="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        class="max-w-full truncate text-left text-sm font-semibold text-v2-text-text-base hover:underline"
                        onClick={() => props.onEdit(info)}
                        title={info.title}
                      >
                        {info.title}
                      </button>
                      <StatusPill status={statusOf(info)} />
                      <Show when={pending()}>
                        <span class="text-[11px] text-[var(--v2-state-fg-warning)]">run in progress</span>
                      </Show>
                    </div>
                    <p class="mt-0.5 line-clamp-1 text-xs text-v2-text-text-muted">{info.prompt}</p>
                    <dl class="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 lg:grid-cols-5">
                      <Field label="Folder" value={folderName(root())} title={root() ?? "No project root"} />
                      <Field label="Agent" value={info.agent ?? "Default"} title={info.agent ?? "Default agent"} />
                      <Field label="Frequency" value={cadence(info)} title={cadence(info)} />
                      <Field
                        label="Next run"
                        value={nextRunLabel(info, props.now)}
                        detail={
                          info.nextRunAt !== undefined && info.nextRunAt !== null
                            ? absoluteTime(info.nextRunAt)
                            : undefined
                        }
                      />
                      <Field label="Last run" value={lastRunLabel(info, props.now)} />
                    </dl>
                  </div>
                  <div class="flex shrink-0 items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={() => props.onRun(info)}
                      disabled={!!pending() || props.busy === `run:${info.id}`}
                      loading={props.busy === `run:${info.id}`}
                    >
                      Run now
                    </Button>
                    <Button variant="ghost" size="small" onClick={() => props.onEdit(info)}>
                      Edit
                    </Button>
                    <Menu gutter={6} modal={false} placement="bottom-end">
                      <Menu.Trigger
                        as={IconButton}
                        variant="ghost-muted"
                        size="small"
                        icon={<Icon name="outline-dots" />}
                        aria-label={`More actions for ${info.title}`}
                      />
                      <Menu.Portal>
                        <Menu.Content>
                          <Menu.Item onSelect={() => props.onDuplicate(info)}>Duplicate</Menu.Item>
                          <Show when={statusOf(info) === "disabled"}>
                            <Show when={info.kind !== "once" || (info.at !== undefined && info.at > props.now)}>
                              <Menu.Item onSelect={() => props.onToggleEnabled(info)}>Enable</Menu.Item>
                            </Show>
                          </Show>
                          <Show when={statusOf(info) !== "disabled"}>
                            <Menu.Item onSelect={() => props.onToggleEnabled(info)}>Disable</Menu.Item>
                            <Menu.Item onSelect={() => props.onToggle(info)}>
                              {statusOf(info) === "paused" ? "Resume" : "Pause"}
                            </Menu.Item>
                          </Show>
                          <Menu.Item onSelect={() => props.onHistory(info)}>View history</Menu.Item>
                          <Menu.Separator />
                          <Menu.Item onSelect={() => props.onDelete(info)}>Delete</Menu.Item>
                        </Menu.Content>
                      </Menu.Portal>
                    </Menu>
                  </div>
                </div>
              </li>
            )
          }}
        </For>
      </ul>
    </Show>
  )
}

function Field(props: { label: string; value: string; detail?: string; title?: string }) {
  return (
    <div class="min-w-0">
      <dt class="text-[10px] uppercase tracking-wide text-v2-text-text-muted">{props.label}</dt>
      <dd class="break-words text-xs leading-4 text-v2-text-text-base" title={props.title ?? props.value}>
        {props.value}
      </dd>
      <Show when={props.detail}>
        <dd class="text-[10px] text-v2-text-text-muted">{props.detail}</dd>
      </Show>
    </div>
  )
}

export function RunHistoryTable(props: {
  entries: ReadonlyArray<RunEntry>
  busy?: string
  onRetry: (run: ScheduleRun) => void
}) {
  return (
    <Show when={props.entries.length > 0} fallback={<Empty text="No execution history yet." />}>
      <ul class="divide-y divide-border-weak-base">
        <For each={props.entries}>
          {(entry) => (
            <li class="flex items-start justify-between gap-4 px-4 py-3 hover:bg-v2-background-bg-layer-02">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <RunStatusPill status={entry.run.status} />
                  <span class="truncate text-sm font-medium text-v2-text-text-base" title={entry.schedule.title}>
                    {entry.schedule.title}
                  </span>
                </div>
                <div class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-v2-text-text-muted">
                  <span>{absoluteTime(entry.run.time.started)}</span>
                  <span>{triggerLabel(entry.run.trigger)}</span>
                  <span>{runDuration(entry.run)}</span>
                  <span>Attempt {entry.run.attempt}</span>
                </div>
                <Show when={entry.run.error}>
                  <p class="mt-1.5 break-words text-[11px] text-[var(--v2-state-fg-danger)]">{entry.run.error}</p>
                </Show>
              </div>
              <Show
                when={
                  entry.run.status === "failed" ||
                  entry.run.status === "interrupted" ||
                  entry.run.status === "cancelled"
                }
              >
                <Button
                  variant="secondary"
                  size="small"
                  onClick={() => props.onRetry(entry.run)}
                  loading={props.busy === `retry:${entry.run.id}`}
                  disabled={props.busy === `retry:${entry.run.id}`}
                >
                  Retry
                </Button>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </Show>
  )
}

function Empty(props: { text: string }) {
  return (
    <div class="flex min-h-24 items-center justify-center px-6 py-8 text-center text-xs text-v2-text-text-muted">{props.text}</div>
  )
}
