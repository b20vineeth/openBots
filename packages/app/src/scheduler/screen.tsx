import type {
  AgentInfo,
  ModelInfo,
  ProjectV2Info,
  ScheduleHealth,
  ScheduleInfo,
  ScheduleRun,
} from "@openbots/client/promise"
import { useParams } from "@solidjs/router"
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { requireServerKey } from "@/shell/routes/session"
import {
  activeRun,
  cadence,
  draftFields,
  draftFrom,
  elapsed,
  emptyDraft,
  kindOf,
  lastRunLabel,
  nextRunLabel,
  parseModel,
  runDuration,
  runTone,
  statusLabel,
  statusOf,
  statusTone,
  viewState,
  type Draft,
} from "./model"

const fieldLabel = "text-xs font-medium text-text-weak"
const field = "mt-1 w-full rounded border border-border-weak-base bg-background-base px-2 py-1 text-sm text-text-strong"
const action = "rounded border border-border-weak-base px-2 py-1 text-xs text-text-weak hover:text-text-strong disabled:opacity-50"

/**
 * Scheduler.
 *
 * A schedule is a saved prompt on a wall clock. Runs go through the ordinary session runtime, so an
 * approval prompt raised by a scheduled run is the same one a chat raises; this screen only plans,
 * starts, and reports. History is fetched on demand and kept per schedule.
 */
export function SchedulerScreen() {
  const params = useParams<{ serverKey: string }>()
  const global = useGlobal()
  const servers = useServers()
  const [schedules, setSchedules] = createSignal<ReadonlyArray<ScheduleInfo>>([])
  const [projects, setProjects] = createSignal<ReadonlyArray<ProjectV2Info>>([])
  const [agents, setAgents] = createSignal<ReadonlyArray<AgentInfo>>([])
  const [models, setModels] = createSignal<ReadonlyArray<ModelInfo>>([])
  const [runs, setRuns] = createSignal<Record<string, ReadonlyArray<ScheduleRun>>>({})
  const [openHistory, setOpenHistory] = createSignal<string>()
  const [draft, setDraft] = createSignal<Draft>()
  const [formError, setFormError] = createSignal<string>()
  const [error, setError] = createSignal<string>()
  const [loading, setLoading] = createSignal(true)
  const [busy, setBusy] = createSignal<string>()
  // Undefined means the worker could not be reached; the UI must not present staleness as idle.
  const [health, setHealth] = createSignal<ScheduleHealth>()

  const connection = () => {
    const connection = servers.visible.find((item) => ServerConnection.key(item) === requireServerKey(params.serverKey))
    return connection ? global.ensureServerCtx(connection) : undefined
  }
  const sdk = () => connection()?.sdk
  const directory = createMemo(() => {
    const project = projects().find((item) => item.id === draft()?.projectID) ?? projects()[0]
    return project?.defaultRoot ?? project?.roots[0]
  })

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
    setLoading(true)
    void refreshHealth()
    try {
      const [scheduleList, projectList] = await Promise.all([
        server.api.schedule.list(),
        server.api.project.projectV2.list(),
      ])
      setSchedules(scheduleList)
      setProjects(projectList)
      setError(undefined)
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setLoading(false)
    }
  }

  createEffect(() => {
    const server = sdk()
    if (!server) return
    void load()
  })

  createEffect(() => {
    if (!sdk()) return
    const timer = setInterval(() => void refreshHealth(), 15_000)
    onCleanup(() => clearInterval(timer))
  })

  // The agent and model catalogs belong to a directory, so they follow the schedule's project.
  createEffect(() => {
    const server = sdk()
    if (!server) return
    const location = directory() ? { location: { directory: directory() } } : {}
    void Promise.all([
      server.api.agent.list(location).then((value) => setAgents(value.data)).catch(() => setAgents([])),
      server.api.model.list(location).then((value) => setModels(value.data)).catch(() => setModels([])),
    ])
  })

  const refreshHistory = async (scheduleID: string) => {
    const server = sdk()
    if (!server) return
    const result = await server.api.schedule.runs({ scheduleID, limit: "25" })
    setRuns((current) => ({ ...current, [scheduleID]: result }))
  }

  const perform = async (key: string, work: () => Promise<void>) => {
    setBusy(key)
    setError(undefined)
    try {
      await work()
      await load()
      const open = openHistory()
      if (open) await refreshHistory(open)
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setBusy(undefined)
    }
  }

  const save = async () => {
    const server = sdk()
    const value = draft()
    if (!server || !value) return
    const fields = draftFields(value)
    if (!fields.ok) return setFormError(fields.message)
    setFormError(undefined)
    setBusy("save")
    try {
      const model = value.model ? parseModel(value.model) : undefined
      if (value.id) {
        await server.api.schedule.update({
          scheduleID: value.id,
          id: value.id,
          ...fields.value,
          agent: value.agent || null,
          model: model ?? null,
          projectID: value.projectID || null,
        })
      } else {
        await server.api.schedule.create({
          ...fields.value,
          ...(value.agent ? { agent: value.agent } : {}),
          ...(model ? { model } : {}),
          ...(value.projectID ? { projectID: value.projectID } : {}),
        })
      }
      setDraft(undefined)
      await load()
    } catch (cause) {
      setFormError(describe(cause))
    } finally {
      setBusy(undefined)
    }
  }

  const toggleHistory = async (info: ScheduleInfo) => {
    if (openHistory() === info.id) return setOpenHistory(undefined)
    setOpenHistory(info.id)
    await perform(`history:${info.id}`, () => refreshHistory(info.id))
  }

  const state = createMemo(() => viewState({ loading: loading(), error: error(), schedules: schedules() }))

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-weak-base px-4 py-3">
        <span class="text-sm font-medium text-text-strong">Scheduler</span>
        <span class="text-xs text-text-weak">
          {schedules().filter((item) => statusOf(item) === "active").length} active ·{" "}
          {schedules().filter((item) => statusOf(item) === "paused").length} paused · {schedules().length} saved
        </span>
        <div class="ml-auto flex items-center gap-2">
          <Show when={busy()}>
            <span class="text-xs text-text-weaker">Working…</span>
          </Show>
          <button type="button" class={action} disabled={busy() !== undefined} onClick={() => void load()}>
            Refresh
          </button>
          <button
            type="button"
            class="rounded border border-border-weak-base px-2 py-1 text-xs text-text-strong hover:bg-background-strong"
            onClick={() => {
              setFormError(undefined)
              setDraft(emptyDraft(projects()[0]?.id ?? ""))
            }}
          >
            New schedule
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border-weak-base bg-background-strong px-4 py-2 text-xs">
        <Show
          when={health()}
          fallback={<span class="text-text-weak">Background service offline</span>}
        >
          {(value) => {
            const heartbeat = value().heartbeatAt
            const stale = heartbeat === null || Date.now() - heartbeat > 60_000
            return (
              <>
                <span
                  class="h-1.5 w-1.5 rounded-full"
                  classList={{ "bg-[var(--v2-state-fg-success)]": !stale, "bg-[var(--v2-state-fg-warning)]": stale }}
                />
                <span class="text-text-strong">Background service running</span>
                <span class="text-text-weaker">pid {value().pid}</span>
                <span class="text-text-weaker">·</span>
                <span class={stale ? "text-[var(--v2-state-fg-warning)]" : "text-text-weak"}>
                  {stale
                    ? "no heartbeat yet"
                    : `last checked ${elapsed(Date.now() - (heartbeat ?? Date.now()))} ago`}
                </span>
                <span class="text-text-weaker">·</span>
                <span class="text-text-weak">
                  {value().pending} due · {value().active} running
                </span>
              </>
            )
          }}
        </Show>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <Show when={error()}>
          {(message) => (
            <div class="m-4 rounded border border-border-weak-base p-3">
              <div class="text-sm text-[var(--v2-state-fg-danger)]">Could not complete that request</div>
              <div class="mt-1 text-xs text-text-weak">{message()}</div>
              <button type="button" class="mt-2 text-xs text-text-strong" onClick={() => void load()}>
                Retry
              </button>
            </div>
          )}
        </Show>

        <Show when={draft()}>
          {(value) => (
            <section class="m-4 rounded border border-border-weak-base p-3">
              <div class="flex items-center gap-2">
                <span class="text-sm font-medium text-text-strong">{value().id ? "Edit schedule" : "New schedule"}</span>
                <button
                  type="button"
                  class="ml-auto text-xs text-text-weak hover:text-text-strong"
                  onClick={() => setDraft(undefined)}
                >
                  Cancel
                </button>
              </div>
              <div class="mt-3 grid gap-3 md:grid-cols-2">
                <label class="block">
                  <span class={fieldLabel}>Title</span>
                  <input
                    class={field}
                    value={value().title}
                    placeholder="Morning test sweep"
                    onInput={(event) => setDraft({ ...value(), title: event.currentTarget.value })}
                  />
                </label>
                <label class="block">
                  <span class={fieldLabel}>Project</span>
                  <select
                    class={field}
                    onChange={(event) => setDraft({ ...value(), projectID: event.currentTarget.value })}
                  >
                    <option value="" selected={value().projectID === ""}>
                      Choose a project
                    </option>
                    <For each={projects()}>
                      {(project) => (
                        <option value={project.id} selected={project.id === value().projectID}>
                          {project.name}
                        </option>
                      )}
                    </For>
                  </select>
                </label>
                <label class="block md:col-span-2">
                  <span class={fieldLabel}>Prompt</span>
                  <textarea
                    class={`${field} min-h-24`}
                    value={value().prompt}
                    placeholder="Run the unit tests, fix any failure, and summarize what changed."
                    onInput={(event) => setDraft({ ...value(), prompt: event.currentTarget.value })}
                  />
                </label>
                <label class="block">
                  <span class={fieldLabel}>Agent</span>
                  <select
                    class={field}
                    onChange={(event) => setDraft({ ...value(), agent: event.currentTarget.value })}
                  >
                    <option value="" selected={value().agent === ""}>
                      Default agent
                    </option>
                    <For each={agents()}>
                      {(agent) => (
                        <option value={agent.id} selected={agent.id === value().agent}>
                          {agent.name}
                        </option>
                      )}
                    </For>
                  </select>
                </label>
                <label class="block">
                  <span class={fieldLabel}>Model</span>
                  <select
                    class={field}
                    onChange={(event) => setDraft({ ...value(), model: event.currentTarget.value })}
                  >
                    <option value="" selected={value().model === ""}>
                      Default model
                    </option>
                    <For each={models()}>
                      {(model) => (
                        <option
                          value={`${model.providerID}/${model.id}`}
                          selected={`${model.providerID}/${model.id}` === value().model}
                        >
                          {model.name}
                        </option>
                      )}
                    </For>
                  </select>
                </label>
                <label class="block">
                  <span class={fieldLabel}>Repeat</span>
                  <select
                    class={field}
                    value={value().kind}
                    onChange={(event) => setDraft({ ...value(), kind: kindOf(event.currentTarget.value) })}
                  >
                    <option value="interval">Fixed interval</option>
                    <option value="cron">Cron expression</option>
                    <option value="once">Once</option>
                  </select>
                </label>
                <label class="block">
                  <span class={fieldLabel}>Timezone</span>
                  <input
                    class={field}
                    value={value().timezone}
                    placeholder="Europe/Berlin"
                    onInput={(event) => setDraft({ ...value(), timezone: event.currentTarget.value })}
                  />
                </label>
                <Show when={value().kind === "interval"}>
                  <label class="block">
                    <span class={fieldLabel}>Minutes between runs</span>
                    <input
                      class={field}
                      type="number"
                      min="1"
                      value={value().everyMinutes}
                      onInput={(event) => setDraft({ ...value(), everyMinutes: event.currentTarget.value })}
                    />
                  </label>
                </Show>
                <Show when={value().kind === "cron"}>
                  <label class="block md:col-span-2">
                    <span class={fieldLabel}>Cron expression</span>
                    <input
                      class={field}
                      value={value().cron}
                      placeholder="0 9 * * 1-5"
                      onInput={(event) => setDraft({ ...value(), cron: event.currentTarget.value })}
                    />
                    <span class="mt-1 block text-xs text-text-weaker">
                      Five fields: minute, hour, day of month, month, day of week. Weekdays at 09:00 is{" "}
                      <span class="text-text-weak">0 9 * * 1-5</span>.
                    </span>
                  </label>
                </Show>
                <Show when={value().kind === "once"}>
                  <label class="block">
                    <span class={fieldLabel}>Run at</span>
                    <input
                      class={field}
                      type="datetime-local"
                      value={value().at}
                      onInput={(event) => setDraft({ ...value(), at: event.currentTarget.value })}
                    />
                  </label>
                </Show>
              </div>
              <Show when={formError()}>
                {(message) => <div class="mt-3 text-xs text-[var(--v2-state-fg-danger)]">{message()}</div>}
              </Show>
              <div class="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  class="whitespace-nowrap rounded border border-border-weak-base px-3 py-1 text-xs text-text-strong hover:bg-background-strong disabled:opacity-50"
                  disabled={busy() !== undefined}
                  onClick={() => void save()}
                >
                  {value().id ? "Save changes" : "Create schedule"}
                </button>
                <span class="text-xs text-text-weaker">
                  Runs use the chosen agent in the project's folder, so approvals and permissions still apply.
                </span>
              </div>
            </section>
          )}
        </Show>

        <Show when={state() === "loading"}>
          <div class="p-4 text-xs text-text-weaker">Loading schedules…</div>
        </Show>

        <Show when={state() === "empty"}>
          <div class="p-4 text-xs text-text-weaker">
            No schedules yet. Create one to run a prompt on a clock, or press Run Now on a saved schedule to try it
            immediately.
          </div>
        </Show>

        <Show when={state() === "ready"}>
          <ul>
            <For each={schedules()}>
              {(info) => (
                <li class="border-b border-border-weak-base">
                  <div class="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3">
                    <div class="min-w-0 flex-1">
                      <div class="flex items-baseline gap-2">
                        <span class="truncate text-sm text-text-strong">{info.title}</span>
                        <span class={`text-xs ${statusTone(statusOf(info))}`}>{statusLabel(statusOf(info))}</span>
                      </div>
                      <div class="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-text-weak">
                        <span>{cadence(info)}</span>
                        <span>·</span>
                        <span>{nextRunLabel(info, Date.now())}</span>
                        <span>·</span>
                        <span class="text-text-weaker">{lastRunLabel(info, Date.now())}</span>
                      </div>
                      <div class="mt-0.5 truncate text-xs text-text-weaker">{info.prompt}</div>
                    </div>
                    <div class="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        class={action}
                        disabled={busy() !== undefined || activeRun(runs()[info.id]) !== undefined}
                        onClick={() =>
                          void perform(`run:${info.id}`, async () => {
                            await sdk()!.api.schedule.run({ scheduleID: info.id })
                          })
                        }
                      >
                        Run now
                      </button>
                      <Show
                        when={statusOf(info) === "paused"}
                        fallback={
                          <button
                            type="button"
                            class={action}
                            disabled={busy() !== undefined}
                            onClick={() =>
                              void perform(`pause:${info.id}`, async () => {
                                await sdk()!.api.schedule.pause({ scheduleID: info.id })
                              })
                            }
                          >
                            Pause
                          </button>
                        }
                      >
                        <button
                          type="button"
                          class={action}
                          disabled={busy() !== undefined}
                          onClick={() =>
                            void perform(`resume:${info.id}`, async () => {
                              await sdk()!.api.schedule.resume({ scheduleID: info.id })
                            })
                          }
                        >
                          Resume
                        </button>
                      </Show>
                      <button type="button" class={action} onClick={() => setDraft(draftFrom(info))}>
                        Edit
                      </button>
                      <button
                        type="button"
                        class={action}
                        disabled={busy() !== undefined}
                        onClick={() =>
                          void perform(`delete:${info.id}`, async () => {
                            await sdk()!.api.schedule.remove({ scheduleID: info.id })
                          })
                        }
                      >
                        Delete
                      </button>
                      <button type="button" class={action} onClick={() => void toggleHistory(info)}>
                        {openHistory() === info.id ? "Hide history" : "History"}
                      </button>
                    </div>
                  </div>

                  <Show when={openHistory() === info.id}>
                    <div class="border-t border-border-weak-base bg-background-strong px-4 py-2">
                      <Show
                        when={(runs()[info.id] ?? []).length > 0}
                        fallback={<div class="py-1 text-xs text-text-weaker">No runs recorded for this schedule.</div>}
                      >
                        <ul>
                          <For each={runs()[info.id] ?? []}>
                            {(run) => (
                              <li class="flex flex-wrap items-baseline gap-x-2 border-b border-border-weak-base py-1 text-xs last:border-b-0">
                                <span class={`w-16 shrink-0 ${runTone(run.status)}`}>{run.status}</span>
                                <span class="text-text-weak">{run.trigger}</span>
                                <span class="text-text-weaker">attempt {run.attempt}</span>
                                <span class="text-text-weaker">{new Date(run.time.started).toLocaleString()}</span>
                                <span class="text-text-weaker">{runDuration(run)}</span>
                                <Show when={run.error}>
                                  {(message) => (
                                    <span class="w-full text-[var(--v2-state-fg-danger)]">{message()}</span>
                                  )}
                                </Show>
                                <Show when={run.status === "failed" || run.status === "cancelled" || run.status === "interrupted"}>
                                  <button
                                    type="button"
                                    class={action}
                                    disabled={busy() !== undefined}
                                    onClick={() =>
                                      void perform(`retry:${run.id}`, async () => {
                                        await sdk()!.api.schedule.retry({ runID: run.id })
                                      })
                                    }
                                  >
                                    Retry
                                  </button>
                                </Show>
                              </li>
                            )}
                          </For>
                        </ul>
                      </Show>
                    </div>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
    </div>
  )
}
