import type { ProjectV2Info, ScheduleHealth, ScheduleInfo, ScheduleRun } from "@openbots/client/promise"
import { useNavigate, useParams, useSearchParams } from "@solidjs/router"
import { createEffect, createMemo, createSignal, onCleanup, Show } from "solid-js"
import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { requireServerKey, schedulerHref } from "@/shell/routes/session"
import { RunHistoryTable, ScheduleTable, SchedulerDashboard } from "./dashboard"
import { duplicateDraft, statusOf, upcomingSchedules, type Draft } from "./model"
import { DialogSchedule } from "./schedule-dialog"

type View = "dashboard" | "all" | "active" | "paused" | "upcoming" | "history"

const viewOf = (value: string | undefined): View => {
  if (value === "active" || value === "paused" || value === "upcoming" || value === "history") return value
  if (value === "all" || value === "disabled") return "all"
  return "dashboard"
}

const viewTitle = (view: View) => {
  if (view === "active") return "Active schedules"
  if (view === "paused") return "Paused schedules"
  if (view === "upcoming") return "Upcoming executions"
  if (view === "history") return "Run history"
  if (view === "all") return "All schedules"
  return "Dashboard"
}

/**
 * Scheduler.
 *
 * A schedule is a saved prompt on a wall clock. Runs go through the ordinary session runtime, so an
 * approval prompt raised by a scheduled run is the same one a chat raises; this screen only plans,
 * starts, and reports. Run history has no global endpoint, so it is assembled from each schedule's
 * own recent runs.
 */
export function SchedulerScreen() {
  const params = useParams<{ serverKey: string }>()
  const [search] = useSearchParams<{ schedule?: string; view?: string }>()
  const global = useGlobal()
  const servers = useServers()
  const dialog = useDialog()
  const navigate = useNavigate()
  const [schedules, setSchedules] = createSignal<ReadonlyArray<ScheduleInfo>>([])
  const [projects, setProjects] = createSignal<ReadonlyArray<ProjectV2Info>>([])
  const [runs, setRuns] = createSignal<Record<string, ReadonlyArray<ScheduleRun>>>({})
  const [error, setError] = createSignal<string>()
  const [loading, setLoading] = createSignal(true)
  const [busy, setBusy] = createSignal<string>()
  const [health, setHealth] = createSignal<ScheduleHealth>()
  const [now, setNow] = createSignal(Date.now())
  let loadVersion = 0

  const connection = () => {
    const connection = servers.visible.find((item) => ServerConnection.key(item) === requireServerKey(params.serverKey))
    return connection ? global.ensureServerCtx(connection) : undefined
  }
  const sdk = () => connection()?.sdk
  const view = () => viewOf(search.view)
  const focused = () => schedules().find((item) => item.id === search.schedule)

  const describe = (cause: unknown) => (cause instanceof Error ? cause.message : "The server refused the request")

  const refreshHealth = async () => {
    const server = sdk()
    if (!server) return setHealth(undefined)
    try {
      setHealth(await server.api.schedule.health())
    } catch {
      setHealth(undefined)
    }
  }

  const load = async () => {
    const server = sdk()
    if (!server) return
    const version = ++loadVersion
    void refreshHealth()
    try {
      const [scheduleList, projectList] = await Promise.all([
        server.api.schedule.list(),
        server.api.project.projectV2.list(),
      ])
      if (version !== loadVersion) return
      setSchedules(scheduleList)
      setProjects(projectList)
      setError(undefined)
      const history = await Promise.all(
        scheduleList.map(async (info) => {
          const list = await server.api.schedule.runs({ scheduleID: info.id, limit: "25" }).catch(() => [])
          return [info.id, list] as const
        }),
      )
      if (version !== loadVersion) return
      setRuns(Object.fromEntries(history))
      setLoading(false)
    } catch (cause) {
      if (version !== loadVersion) return
      setError(describe(cause))
      setLoading(false)
    }
  }

  createEffect(() => {
    if (!sdk()) return
    void load()
  })

  createEffect(() => {
    if (!sdk()) return
    const timer = setInterval(() => void refreshHealth(), 15_000)
    onCleanup(() => clearInterval(timer))
  })

  createEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    onCleanup(() => clearInterval(timer))
  })

  const perform = async (key: string, work: (server: NonNullable<ReturnType<typeof sdk>>) => Promise<unknown>) => {
    const server = sdk()
    if (!server) return
    setBusy(key)
    setError(undefined)
    try {
      await work(server)
      await load()
      void refreshHealth()
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setBusy(undefined)
    }
  }

  const openSchedule = (info?: ScheduleInfo, draft?: Draft) => {
    const server = sdk()
    if (!server) return
    dialog.show(() => (
      <DialogSchedule sdk={server} schedule={info} draft={draft} projects={projects()} onSaved={load} />
    ))
  }

  const toggleEnabled = (info: ScheduleInfo) =>
    void perform(`enabled:${info.id}`, (server) =>
      server.api.schedule.update({ scheduleID: info.id, id: info.id, enabled: !info.enabled }),
    )

  const openHistory = (info?: ScheduleInfo) => {
    if (!params.serverKey) return
    const href = schedulerHref(requireServerKey(params.serverKey))
    navigate(info ? `${href}?view=history&schedule=${info.id}` : `${href}?view=history`)
  }

  const shownSchedules = createMemo(() => {
    const base = search.schedule ? schedules().filter((item) => item.id === search.schedule) : schedules()
    const current = view()
    if (current === "active" || current === "paused") return base.filter((item) => statusOf(item) === current)
    if (current === "upcoming") return upcomingSchedules(base, Number.MAX_SAFE_INTEGER)
    return base
  })

  const historyEntries = createMemo(() => {
    const list = schedules().filter((item) => !search.schedule || item.id === search.schedule)
    return list
      .flatMap((schedule) => (runs()[schedule.id] ?? []).map((run) => ({ schedule, run })))
      .sort((left, right) => right.run.time.started - left.run.time.started)
  })

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header class="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-v2-border-border-muted px-4 py-3 sm:px-6">
        <div class="min-w-0">
          <h1 class="text-sm font-semibold text-v2-text-text-base">Scheduler</h1>
          <p class="mt-0.5 text-xs text-v2-text-text-muted">
            {schedules().filter((item) => statusOf(item) === "active").length} active ·{" "}
            {schedules().filter((item) => statusOf(item) === "paused").length} paused · {schedules().length} saved
            <Show when={focused()}>{(info) => <> · {info().title}</>}</Show>
          </p>
        </div>
        <div class="ml-auto flex flex-wrap items-center gap-2">
          <Show when={busy()}>
            <span class="text-xs text-v2-text-text-muted" aria-live="polite">
              Working…
            </span>
          </Show>
          <Button
            variant="secondary"
            icon="refresh"
            onClick={() => {
              void load()
              void refreshHealth()
            }}
            disabled={busy() !== undefined || loading()}
          >
            Refresh
          </Button>
          <Button variant="primary" icon="plus" onClick={() => openSchedule()} disabled={loading() || !sdk()}>
            New schedule
          </Button>
        </div>
      </header>

      <div class="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <div class="mx-auto flex w-full max-w-[1440px] flex-col gap-4">
          <Show when={error()}>
            {(message) => (
              <div class="rounded-xl border border-v2-state-border-danger bg-v2-state-bg-danger px-4 py-3">
                <div class="text-sm font-medium text-v2-state-fg-danger">Could not complete that request</div>
                <div class="mt-1 text-xs text-v2-state-fg-danger">{message()}</div>
                <button type="button" class="mt-2 text-xs font-medium text-v2-text-text-base underline" onClick={() => void load()}>
                  Retry
                </button>
              </div>
            )}
          </Show>

          <Show when={!loading()} fallback={<div class="px-1 py-6 text-xs text-v2-text-text-muted">Loading schedules…</div>}>
            <Show when={view() === "dashboard"}>
                <Show
                  when={schedules().length > 0}
                  fallback={
                    <div class="flex flex-col items-start gap-3 rounded-xl border border-v2-border-border-muted bg-v2-background-bg-layer-01 px-6 py-10">
                      <h2 class="text-base font-semibold text-v2-text-text-base">No schedules yet</h2>
                      <p class="max-w-xl text-sm text-v2-text-text-muted">
                        Save a prompt to run on a clock. Runs use a project folder and the normal approval rules, and
                        continue while this window is closed.
                      </p>
                      <Button variant="primary" icon="plus" onClick={() => openSchedule()}>
                        New schedule
                      </Button>
                    </div>
                  }
                >
                  <SchedulerDashboard
                    schedules={schedules()}
                    projects={projects()}
                    runs={runs()}
                    health={health()}
                    now={now()}
                    busy={busy()}
                    onEdit={(info) => openSchedule(info)}
                    onDuplicate={(info) => openSchedule(undefined, duplicateDraft(info))}
                    onToggleEnabled={toggleEnabled}
                    onRun={(info) =>
                      void perform(`run:${info.id}`, (server) => server.api.schedule.run({ scheduleID: info.id }))
                    }
                    onToggle={(info) =>
                      void perform(`${statusOf(info) === "paused" ? "resume" : "pause"}:${info.id}`, (server) =>
                        statusOf(info) === "paused"
                          ? server.api.schedule.resume({ scheduleID: info.id })
                          : server.api.schedule.pause({ scheduleID: info.id }),
                      )
                    }
                    onDelete={(info) =>
                      void perform(`delete:${info.id}`, (server) => server.api.schedule.remove({ scheduleID: info.id }))
                    }
                    onHistory={openHistory}
                    onRetry={(run) => void perform(`retry:${run.id}`, (server) => server.api.schedule.retry({ runID: run.id }))}
                  />
                </Show>
            </Show>

            <Show when={view() === "history"}>
                <section class="flex flex-col rounded-xl border border-v2-border-border-muted bg-v2-background-bg-layer-01">
                  <header class="flex flex-wrap items-center justify-between gap-3 border-b border-v2-border-border-muted px-4 py-3">
                    <div>
                      <h2 class="text-sm font-semibold text-v2-text-text-base">
                        {focused()?.title ?? "All schedules"}
                      </h2>
                      <p class="mt-0.5 text-xs text-v2-text-text-muted">
                        {historyEntries().length} recent attempt{historyEntries().length === 1 ? "" : "s"} · newest
                        first
                      </p>
                    </div>
                    <Show when={focused()}>
                      <Button variant="secondary" size="small" onClick={() => openHistory()}>
                        All schedules
                      </Button>
                    </Show>
                  </header>
                  <RunHistoryTable
                    entries={historyEntries()}
                    busy={busy()}
                    onRetry={(run) => void perform(`retry:${run.id}`, (server) => server.api.schedule.retry({ runID: run.id }))}
                  />
                </section>
            </Show>

            <Show when={view() !== "dashboard" && view() !== "history"}>
                <section class="flex flex-col rounded-xl border border-v2-border-border-muted bg-v2-background-bg-layer-01">
                  <header class="flex flex-wrap items-center justify-between gap-3 border-b border-v2-border-border-muted px-4 py-3">
                    <div>
                      <h2 class="text-sm font-semibold text-v2-text-text-base">{viewTitle(view())}</h2>
                      <p class="mt-0.5 text-xs text-v2-text-text-muted">{shownSchedules().length} schedule{shownSchedules().length === 1 ? "" : "s"}</p>
                    </div>
                  </header>
                  <ScheduleTable
                    schedules={shownSchedules()}
                    projects={projects()}
                    runs={runs()}
                    now={now()}
                    busy={busy()}
                    onEdit={(info) => openSchedule(info)}
                    onDuplicate={(info) => openSchedule(undefined, duplicateDraft(info))}
                    onToggleEnabled={toggleEnabled}
                    onRun={(info) =>
                      void perform(`run:${info.id}`, (server) => server.api.schedule.run({ scheduleID: info.id }))
                    }
                    onToggle={(info) =>
                      void perform(`${statusOf(info) === "paused" ? "resume" : "pause"}:${info.id}`, (server) =>
                        statusOf(info) === "paused"
                          ? server.api.schedule.resume({ scheduleID: info.id })
                          : server.api.schedule.pause({ scheduleID: info.id }),
                      )
                    }
                    onDelete={(info) =>
                      void perform(`delete:${info.id}`, (server) => server.api.schedule.remove({ scheduleID: info.id }))
                    }
                    onHistory={openHistory}
                  />
                </section>
            </Show>
          </Show>
        </div>
      </div>
    </div>
  )
}
