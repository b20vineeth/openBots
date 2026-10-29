import { Button } from "@openbots/ui/button"
import { Spinner } from "@openbots/ui/spinner"
import { createMemo, createSignal, For, onCleanup, Show, type Accessor } from "solid-js"
import { Memory } from "@openbots/schema/memory"
import { createKeyed, useExtension, type IpcClient, type Live } from "../sdk"
import { MemorySnapshot } from "./contract"
import type Debug from "./index"
import {
  formatAge,
  formatClock,
  formatDuration,
  formatMiB,
  summarize,
  type FamilyKey,
  type MemoryReading,
  type ProcessRow,
  type Summary,
} from "./memory-view"

// WP-04 P2.02: the Memory Usage settings page. It is a reader of the P2.01 snapshot only — nothing here measures,
// polls, enforces a budget or touches a process. One snapshot is taken when the page mounts and again when the user
// presses Refresh; there is no timer.

/** The client of the `debug.memory` Ipc. */
type MemoryClient = IpcClient<typeof MemorySnapshot.spec>

/** Everything the page says, resolved from the extension's own copy. */
export type MemoryCopy = {
  readonly title: string
  readonly description: string
  readonly summaryTitle: string
  readonly totalLabel: string
  readonly processesLabel: string
  /** A family's process count, with the count-sensitive wording its locale needs. */
  readonly processCount: (count: number) => string
  readonly unmeasuredLabel: string
  readonly statusLabel: string
  readonly measuredAtLabel: string
  readonly durationLabel: string
  readonly estimatedLabel: string
  readonly measuring: string
  readonly refresh: string
  readonly complete: string
  readonly partial: string
  readonly unknown: string
  readonly processesTitle: string
  readonly columnProcess: string
  readonly columnSource: string
  readonly columnMemory: string
  readonly columnStatus: string
  readonly measured: string
  readonly stale: string
  readonly staleUnknown: string
  readonly unavailable: string
  readonly unsupported: string
  readonly failedRow: string
  readonly notCounted: string
  readonly groupsTitle: string
  readonly family: Record<FamilyKey, string>
  readonly noticesTitle: string
  readonly unmeasured: string
  readonly warning: string
  readonly emptyTitle: string
  readonly emptyDetail: string
  readonly errorTitle: string
  readonly unavailableTitle: string
  readonly unavailableDetail: string
  readonly categories: Record<Memory.Row["category"], string>
}

/** What the reader has to show right now. `reading` survives a failure, so a stale frame is never blank. */
export type MemoryViewState = {
  readonly status: "loading" | "ready" | "failed" | "unavailable"
  readonly reading?: MemoryReading
  readonly error?: string
}

export type MemoryReader = {
  readonly state: Accessor<MemoryViewState>
  readonly refresh: () => void
}

/**
 * Reads one snapshot per request. The first read happens when the page mounts and the provider is active; later
 * reads happen only when `refresh` is called. A new request aborts the previous one, and a reader whose owner is
 * gone ignores anything still in flight.
 */
export function createMemoryReader(live: Accessor<Live<MemoryClient>>): MemoryReader {
  const [state, setState] = createSignal<MemoryViewState>({ status: "loading" })
  let controller: AbortController | undefined
  let request = 0
  let stopped = false

  const read = (client: MemoryClient) => {
    controller?.abort()
    controller = new AbortController()

    const id = ++request
    const signal = controller.signal
    setState((previous) => ({ status: "loading", reading: previous.reading }))

    void client.read({ signal }).then(
      (reading) => {
        if (stopped || id !== request) return
        setState({ status: "ready", reading })
      },
      (cause: unknown) => {
        // An aborted request is a replaced or cancelled one, not a failure to report.
        if (stopped || id !== request) return
        setState((previous) => ({
          status: "failed",
          reading: previous.reading,
          error: cause instanceof Error ? cause.message : String(cause),
        }))
      },
    )
  }

  // A provider generation is the page's lifetime source: measure once it is active, and report the gap otherwise.
  createKeyed(live, (client) => read(client), {
    otherwise: () => {
      controller?.abort()
      request++
      setState({ status: "unavailable" })
    },
  })

  onCleanup(() => {
    stopped = true
    request++
    controller?.abort()
  })

  return {
    state,
    refresh: () => {
      const current = live()

      if (current.status !== "active") return setState({ status: "unavailable" })

      read(current.value)
    },
  }
}

/** The page, reading the extension's copy and the live Ipc. */
export default function MemoryUsage() {
  const ctx = useExtension<typeof Debug>()
  const memory = ctx.uses.memory
  const reader = createMemoryReader(memory)

  const copy = (): MemoryCopy => ({
    title: ctx.t("memory.title"),
    description: ctx.t("memory.description"),
    summaryTitle: ctx.t("memory.summary.title"),
    totalLabel: ctx.t("memory.total"),
    processesLabel: ctx.t("memory.processes"),
    processCount: (count) => ctx.plural("memory.family.processes", count),
    unmeasuredLabel: ctx.t("memory.unmeasured.count"),
    statusLabel: ctx.t("memory.status"),
    measuredAtLabel: ctx.t("memory.measuredAt"),
    durationLabel: ctx.t("memory.duration"),
    estimatedLabel: ctx.t("memory.estimated"),
    measuring: ctx.t("memory.measuring"),
    refresh: ctx.t("memory.refresh"),
    complete: ctx.t("memory.complete"),
    partial: ctx.t("memory.partial"),
    unknown: ctx.t("memory.unknown"),
    processesTitle: ctx.t("memory.processes.title"),
    columnProcess: ctx.t("memory.column.process"),
    columnSource: ctx.t("memory.column.source"),
    columnMemory: ctx.t("memory.column.memory"),
    columnStatus: ctx.t("memory.column.status"),
    measured: ctx.t("memory.row.measured"),
    stale: ctx.t("memory.row.stale"),
    staleUnknown: ctx.t("memory.row.staleUnknown"),
    unavailable: ctx.t("memory.row.unavailable"),
    unsupported: ctx.t("memory.row.unsupported"),
    failedRow: ctx.t("memory.row.failed"),
    notCounted: ctx.t("memory.row.notCounted"),
    groupsTitle: ctx.t("memory.groups.title"),
    family: {
      electron: ctx.t("memory.family.electron"),
      server: ctx.t("memory.family.server"),
      other: ctx.t("memory.family.other"),
    },
    noticesTitle: ctx.t("memory.notices.title"),
    unmeasured: ctx.t("memory.notice.unmeasured"),
    warning: ctx.t("memory.notice.warning"),
    emptyTitle: ctx.t("memory.empty.title"),
    emptyDetail: ctx.t("memory.empty.detail"),
    errorTitle: ctx.t("memory.error"),
    unavailableTitle: ctx.t("memory.unavailable.title"),
    unavailableDetail: ctx.t("memory.unavailable.detail"),
    categories: {
      "electron.main": ctx.t("memory.category.electron.main"),
      "electron.gpu": ctx.t("memory.category.electron.gpu"),
      "electron.utility": ctx.t("memory.category.electron.utility"),
      "electron.renderer": ctx.t("memory.category.electron.renderer"),
      "browser.view": ctx.t("memory.category.browser.view"),
      "server.bun": ctx.t("memory.category.server.bun"),
      "server.ripgrep": ctx.t("memory.category.server.ripgrep"),
      "server.shell": ctx.t("memory.category.server.shell"),
      "server.pty": ctx.t("memory.category.server.pty"),
      "server.mcp": ctx.t("memory.category.server.mcp"),
      "server.index": ctx.t("memory.category.server.index"),
      "agent.session": ctx.t("memory.category.agent.session"),
      "lsp.server": ctx.t("memory.category.lsp.server"),
      other: ctx.t("memory.category.other"),
    },
  })

  return <MemoryUsageView state={reader.state()} copy={copy()} onRefresh={reader.refresh} />
}

/**
 * The rendered page. It takes plain data and one callback, so a test can render the production markup without an
 * extension host; everything above it is wiring.
 */
export function MemoryUsageView(props: {
  readonly state: MemoryViewState
  readonly copy: MemoryCopy
  readonly onRefresh: () => void
}) {
  const summary = createMemo(() => (props.state.reading === undefined ? undefined : summarize(props.state.reading)))
  const loading = () => props.state.status === "loading"

  const readout = {
    total: createMemo(() => {
      const current = summary()

      return current === undefined ? undefined : formatMiB(current.totalBytes)
    }),
    processes: createMemo(() => summary()?.processCount),
    unmeasured: createMemo(() => summary()?.unmeasuredCount),
    completeness: createMemo(() => completenessLabel(summary()?.completeness, props.copy)),
  }

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex flex-col gap-1">
            <h2 class="settings-tab-title">{props.copy.title}</h2>
            <span class="text-11-regular text-v2-text-text-muted">{props.copy.description}</span>
          </div>
        </div>
      </div>

      <div class="settings-tab-body settings-tab-body--sectioned">
        <Show
          when={props.state.status !== "unavailable"}
          fallback={
            <section class="settings-section" role="status" aria-label={props.copy.unavailableTitle}>
              <h3 class="settings-section-title">{props.copy.unavailableTitle}</h3>
              <p class="text-12-regular text-v2-text-text-muted">{props.copy.unavailableDetail}</p>
            </section>
          }
        >
          <section class="settings-section" aria-label={props.copy.summaryTitle}>
            <div data-component="settings-list">
              <div data-component="settings-row">
                <div data-slot="settings-row-copy">
                  <div data-slot="settings-row-title">{props.copy.summaryTitle}</div>
                  <div data-slot="settings-row-description">
                    <Show when={summary()} fallback={<span>{props.copy.measuring}</span>}>
                      {(value) => (
                        <span>
                          {props.copy.measuredAtLabel} {formatClock(value().at)} · {props.copy.durationLabel}{" "}
                          {formatDuration(value().durationMs)}
                          <Show when={value().estimatedBytes > 0}>
                            {" · "}
                            {props.copy.estimatedLabel} {formatMiB(value().estimatedBytes)}
                          </Show>
                        </span>
                      )}
                    </Show>
                  </div>
                </div>
                <div data-slot="settings-row-control" class="flex items-center gap-3">
                  <Show when={loading()}>
                    <Spinner class="size-3.5 text-v2-icon-icon-muted" />
                    <span class="text-11-regular text-v2-text-text-muted">{props.copy.measuring}</span>
                  </Show>
                  <Button variant="outline" icon="refresh" disabled={loading()} onClick={() => props.onRefresh()}>
                    {props.copy.refresh}
                  </Button>
                </div>
              </div>

              <div data-component="settings-row">
                <div class="grid w-full grid-cols-2 gap-4 py-3 sm:grid-cols-4">
                  <Stat label={props.copy.totalLabel} value={readout.total()} />
                  <Stat label={props.copy.processesLabel} value={readout.processes()?.toString()} />
                  <Stat label={props.copy.unmeasuredLabel} value={readout.unmeasured()?.toString()} />
                  <Stat label={props.copy.statusLabel} value={readout.completeness() ?? props.copy.measuring} />
                </div>
              </div>
            </div>

            <Show when={props.state.error}>
              {(error) => (
                <p class="text-12-regular text-text-danger-base" role="alert">
                  {props.copy.errorTitle}: {error()}
                </p>
              )}
            </Show>
          </section>

          <Show when={summary()}>
            {(value) => (
              <>
                <section class="settings-section" aria-label={props.copy.processesTitle}>
                  <h3 class="settings-section-title">{props.copy.processesTitle}</h3>
                  <Show
                    when={value().rows.length > 0}
                    fallback={
                      <div data-component="settings-list">
                        <div class="py-4">
                          <p class="text-12-regular text-v2-text-text-base">{props.copy.emptyTitle}</p>
                          <p class="text-11-regular text-v2-text-text-muted">{props.copy.emptyDetail}</p>
                        </div>
                      </div>
                    }
                  >
                    <div data-component="settings-list" class="overflow-x-auto">
                      <table class="w-full border-collapse text-left">
                        <thead>
                          <tr class="text-11-regular text-v2-text-text-muted">
                            <th scope="col" class="py-2 pe-4 font-normal">
                              {props.copy.columnProcess}
                            </th>
                            <th scope="col" class="py-2 pe-4 font-normal">
                              {props.copy.columnSource}
                            </th>
                            <th scope="col" class="py-2 pe-4 text-right font-normal">
                              {props.copy.columnMemory}
                            </th>
                            <th scope="col" class="py-2 font-normal">
                              {props.copy.columnStatus}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          <For each={value().rows}>
                            {(row) => (
                              <tr class="border-t border-v2-border-border-muted align-top">
                                <td class="py-2 pe-4">
                                  <div class="text-12-regular text-v2-text-text-base">
                                    {props.copy.categories[row.category]}
                                  </div>
                                  <div class="text-11-regular text-v2-text-text-muted">
                                    <Show keyed when={row.pid} fallback={<span>{props.copy.notCounted}</span>}>
                                      {(pid) => <span dir="ltr">pid {pid}</span>}
                                    </Show>
                                  </div>
                                </td>
                                <td class="py-2 pe-4 font-mono text-11-regular text-v2-text-text-muted">
                                  <span dir="ltr">{row.source}</span>
                                </td>
                                <td class="py-2 pe-4 text-right tabular-nums">
                                  <span class="text-12-regular text-v2-text-text-base">
                                    {row.bytes === null ? props.copy.notCounted : formatMiB(row.bytes)}
                                  </span>
                                </td>
                                <td class="py-2">
                                  <div
                                    classList={{
                                      "text-11-regular": true,
                                      "text-text-danger-base": row.state === "error",
                                      "text-v2-text-text-muted": row.state !== "error",
                                    }}
                                  >
                                    {stateLabel(row, props.copy)}
                                  </div>
                                  <Show when={row.reason}>
                                    {(reason) => <div class="text-11-regular text-v2-text-text-muted">{reason()}</div>}
                                  </Show>
                                </td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                    </div>
                  </Show>
                </section>

                <section class="settings-section" aria-label={props.copy.groupsTitle}>
                  <h3 class="settings-section-title">{props.copy.groupsTitle}</h3>
                  <div data-component="settings-list">
                    <For each={value().families}>
                      {(family) => (
                        <div data-component="settings-row">
                          <div data-slot="settings-row-copy">
                            <div data-slot="settings-row-title">{props.copy.family[family.key]}</div>
                            <div data-slot="settings-row-description">
                              <For each={family.categories}>
                                {(category, index) => (
                                  <>
                                    <Show when={index() > 0}>{" · "}</Show>
                                    {props.copy.categories[category.category]} {formatMiB(category.bytes)}
                                  </>
                                )}
                              </For>
                            </div>
                          </div>
                          <div data-slot="settings-row-control" class="flex items-baseline gap-3 tabular-nums">
                            <span class="text-11-regular text-v2-text-text-muted">
                              {props.copy.processCount(family.count)}
                            </span>
                            <span class="text-13-medium text-v2-text-text-base">{formatMiB(family.bytes)}</span>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </section>

                <Show when={value().notices.length > 0}>
                  <section class="settings-section" aria-label={props.copy.noticesTitle}>
                    <h3 class="settings-section-title">{props.copy.noticesTitle}</h3>
                    <div data-component="settings-list">
                      <div class="flex flex-col gap-2 py-3">
                        <For each={value().notices}>
                          {(notice) => (
                            <div class="text-11-regular">
                              <span class="text-v2-text-text-base">
                                {notice.kind === "unmeasured" ? props.copy.unmeasured : props.copy.warning}
                                <Show when={notice.subject !== ""}> {notice.subject}</Show>
                              </span>
                              <span class="text-v2-text-text-muted"> — {notice.detail}</span>
                            </div>
                          )}
                        </For>
                      </div>
                    </div>
                  </section>
                </Show>
              </>
            )}
          </Show>
        </Show>
      </div>
    </>
  )
}

function Stat(props: { readonly label: string; readonly value: string | undefined }) {
  return (
    <div class="flex flex-col gap-1">
      <span class="text-11-regular text-v2-text-text-muted">{props.label}</span>
      <span class="text-16-medium tabular-nums text-v2-text-text-base" dir="ltr">
        {props.value ?? "—"}
      </span>
    </div>
  )
}

function completenessLabel(completeness: Summary["completeness"] | undefined, copy: MemoryCopy) {
  switch (completeness) {
    case "complete":
      return copy.complete
    case "partial":
      return copy.partial
    case "unknown":
      return copy.unknown
  }
}

function stateLabel(row: ProcessRow, copy: MemoryCopy) {
  if (row.state === "measured") return copy.measured

  if (row.state === "stale") return `${copy.stale} · ${row.ageMs === null ? copy.staleUnknown : formatAge(row.ageMs)}`

  if (row.state === "unsupported") return copy.unsupported

  if (row.state === "error") return copy.failedRow

  return copy.unavailable
}
