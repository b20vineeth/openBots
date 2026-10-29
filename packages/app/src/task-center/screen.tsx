import type { TaskRow, TaskSnapshot } from "@openbots/client/promise"
import { useNavigate, useParams } from "@solidjs/router"
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { requireServerKey } from "@/shell/routes/session"
import {
  counts,
  errorLine,
  groups,
  icon,
  index,
  meta,
  progress,
  sessionHref,
  stateClass,
  stateLabel,
  timing,
  viewState,
} from "./model"
import { createRefreshQueue, subscribeTasks } from "./subscription"

const glyph: Record<ReturnType<typeof icon>, string> = {
  dot: "●",
  hollow: "○",
  check: "✓",
  alert: "!",
  slash: "⊘",
  clock: "◔",
}

/**
 * Task Center (WP-09.04). A read-only view over the server's task projection: no tab strip, no side
 * panel, no timer. Freshness comes from one request on entry and from the lifecycle events the
 * client already receives; a burst of events coalesces into a single refresh.
 */
export function TaskCenterScreen() {
  const params = useParams<{ serverKey: string }>()
  const global = useGlobal()
  const servers = useServers()
  const navigate = useNavigate()
  const [snapshot, setSnapshot] = createSignal<TaskSnapshot>()
  const [error, setError] = createSignal<string>()
  const [loading, setLoading] = createSignal(true)
  const [refreshing, setRefreshing] = createSignal(false)
  // Set while the screen is mounted; the Refresh button shares the coalescer the events use.
  let request: (() => void) | undefined

  const connection = () => {
    const connection = servers.visible.find((item) => ServerConnection.key(item) === requireServerKey(params.serverKey))
    return connection ? global.ensureServerCtx(connection) : undefined
  }

  createEffect(() => {
    const ctx = connection()
    if (!ctx) return
    const load = async () => {
      setRefreshing(true)
      try {
        const response = await ctx.sdk.api.task.list()
        setSnapshot(response.data)
        setError(undefined)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not load tasks")
      } finally {
        setRefreshing(false)
        setLoading(false)
      }
    }
    const queue = createRefreshQueue(load)
    request = () => queue.request()
    const unsubscribe = subscribeTasks(
      (type, handler) => ctx.data.on(type, handler),
      () => queue.request(),
    )
    onCleanup(() => {
      unsubscribe()
      queue.dispose()
      request = undefined
    })
    void load()
  })

  return (
    <TaskCenterView
      serverKey={params.serverKey}
      snapshot={snapshot()}
      state={viewState({ loading: loading(), error: error(), rows: snapshot()?.rows ?? [] })}
      error={error()}
      refreshing={refreshing()}
      connected={(connection()?.sdk.connection.status() ?? "connected") === "connected"}
      onRefresh={() => request?.()}
      onOpen={(row) => {
        const href = sessionHref(params.serverKey, row)
        if (href) navigate(href)
      }}
    />
  )
}

export type TaskCenterViewProps = {
  readonly serverKey: string
  readonly snapshot: TaskSnapshot | undefined
  readonly state: ReturnType<typeof viewState>
  readonly error: string | undefined
  readonly refreshing: boolean
  readonly connected: boolean
  readonly onRefresh: () => void
  readonly onOpen: (row: TaskRow) => void
}

/** The render surface, kept free of data access so every state is reachable from a fixture. */
export function TaskCenterView(props: TaskCenterViewProps) {
  const rows = createMemo(() => props.snapshot?.rows ?? [])
  const now = createMemo(() => props.snapshot?.at ?? 0)
  const parents = createMemo(() => index(rows()))
  const summary = createMemo(() => counts(rows()))
  const sections = createMemo(() => groups(rows()))

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-weak-base px-4 py-3">
        <span class="text-sm font-medium text-text-strong">Tasks</span>
        <span class="text-xs text-text-weak">
          {summary().active} active · {summary().failed} failed · {summary().cancelled} cancelled · {summary().recent}{" "}
          recent
        </span>
        <div class="ml-auto flex items-center gap-3">
          <Show when={!props.connected}>
            <span class="text-xs text-[var(--v2-state-fg-warning)]">Reconnecting</span>
          </Show>
          <Show when={props.refreshing}>
            <span class="text-xs text-text-weaker">Updating…</span>
          </Show>
          <button
            type="button"
            class="rounded border border-border-weak-base px-2 py-1 text-xs text-text-weak hover:text-text-strong disabled:opacity-50"
            disabled={props.refreshing}
            onClick={() => props.onRefresh()}
          >
            Refresh
          </button>
        </div>
      </div>

      <Show when={props.state === "error"}>
        <div class="m-4 rounded border border-border-weak-base p-3">
          <div class="text-sm text-[var(--v2-state-fg-danger)]">Could not load tasks</div>
          <div class="mt-1 text-xs text-text-weak">{props.error}</div>
          <button type="button" class="mt-2 text-xs text-text-strong" onClick={() => props.onRefresh()}>
            Retry
          </button>
        </div>
      </Show>

      <Show when={props.state === "loading"}>
        <div class="p-4 text-xs text-text-weaker">Loading tasks…</div>
      </Show>

      <Show when={props.state === "empty"}>
        <div class="p-4 text-xs text-text-weaker">
          No tasks yet. Running work appears here as soon as a conversation starts.
        </div>
      </Show>

      <Show when={props.state === "ready"}>
        <div class="min-h-0 flex-1 overflow-y-auto">
          <For each={sections()}>
            {(section) => (
              <Show when={section.rows.length > 0}>
                <section>
                  <h2 class="sticky top-0 z-10 bg-background-base px-4 py-2 text-xs font-medium tracking-wide text-text-weak">
                    {section.title}{" "}
                    <span class="ml-2 text-text-weaker">{section.rows.length}</span>
                  </h2>
                  <ul>
                    <For each={section.rows}>
                      {(row) => (
                        <li>
                          <button
                            type="button"
                            class="flex w-full items-start gap-3 border-b border-border-weak-base px-4 py-2 text-left hover:bg-background-strong"
                            onClick={() => props.onOpen(row)}
                          >
                            <span
                              aria-hidden="true"
                              class={`mt-0.5 w-4 shrink-0 text-center text-xs ${stateClass(row.state)}`}
                            >
                              {glyph[icon(row.state)]}
                            </span>
                            <span class="min-w-0 flex-1">
                              <span class="flex items-baseline gap-2">
                                <span class="truncate text-sm text-text-strong">{row.title}</span>
                                <span class="ml-auto shrink-0 text-xs text-text-weaker" title={timing(row, now()).title}>
                                  {timing(row, now()).label}
                                </span>
                              </span>
                              <span class="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-text-weak">
                                <span class={stateClass(row.state)}>{stateLabel(row.state)}</span>
                                <span>·</span>
                                <span>{meta(row, parents()).text}</span>
                                <span>·</span>
                                <span class="text-text-weaker">Project {meta(row, parents()).project}</span>
                              </span>
                              <Show when={progress(row)}>
                                {(label) => <span class="mt-0.5 block text-xs text-text-weaker">{label()}</span>}
                              </Show>
                              <Show when={errorLine(row)}>
                                {(message) => (
                                  <span class="mt-0.5 block truncate text-xs text-[var(--v2-state-fg-danger)]">
                                    {message()}
                                  </span>
                                )}
                              </Show>
                            </span>
                          </button>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              </Show>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}
