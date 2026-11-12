import type { ProjectV2Info, ScheduleInfo, ScheduleRun } from "@openbots/client/promise"
import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { createMemo, createSignal, For, onMount, Show } from "solid-js"
import { draftForUpdate, matchSchedules, type ScheduleRequest } from "@/composer/schedule-command"
import type { ServerSDK } from "@/runtime/server/client"
import { showToast } from "@/shell/notifications/toast"
import { cadence, projectNameOf, runTone, statusLabel, statusOf, type Draft } from "./model"

const actionTitle = (intent: ScheduleRequest["intent"]) => {
  if (intent === "pause") return "Pause schedule"
  if (intent === "resume") return "Resume schedule"
  if (intent === "delete") return "Delete schedule"
  if (intent === "run") return "Run schedule now"
  if (intent === "history") return "Run history"
  if (intent === "list") return "Schedules"
  return "Review schedule"
}

const successMessage = (intent: ScheduleRequest["intent"], title: string) => {
  if (intent === "pause") return `Paused “${title}”`
  if (intent === "resume") return `Resumed “${title}”`
  if (intent === "delete") return `Deleted “${title}”`
  if (intent === "run") return `Started “${title}”`
  return "Schedule updated"
}

const runStatusLabel = (status: ScheduleRun["status"]) =>
  status === "succeeded"
    ? "Succeeded"
    : status === "failed"
      ? "Failed"
      : status === "running"
        ? "Running"
        : status === "queued"
          ? "Queued"
          : status === "cancelled"
            ? "Cancelled"
            : "Interrupted"

/**
 * Handles the non-form outcomes of `/schedule`: choosing an ambiguous target, listing schedules,
 * showing history, and confirming pause/resume/run/delete. The create/edit form stays in
 * DialogSchedule so both entry points share validation and persistence.
 */
export function DialogScheduleCommand(props: {
  sdk: ServerSDK
  projects: ReadonlyArray<ProjectV2Info>
  schedules: ReadonlyArray<ScheduleInfo>
  request: ScheduleRequest
  /** A partially interpreted draft, used when a create request needs review or clarification. */
  draft?: Draft
  onOpenEditor: (info?: ScheduleInfo, draft?: Draft) => void
}) {
  const dialog = useDialog()
  const matches = createMemo(() => matchSchedules(props.schedules, props.request.target))
  const candidates = createMemo(() => ((props.request.target ? matches() : props.schedules) as ReadonlyArray<ScheduleInfo>))
  const [selected, setSelected] = createSignal<ScheduleInfo | undefined>(
    (props.request.intent === "pause" ||
      props.request.intent === "resume" ||
      props.request.intent === "delete" ||
      props.request.intent === "run") &&
      candidates().length === 1
      ? candidates()[0]
      : undefined,
  )
  const [runs, setRuns] = createSignal<Record<string, ReadonlyArray<ScheduleRun>>>({})
  const [loadingHistory, setLoadingHistory] = createSignal(false)
  const [historyError, setHistoryError] = createSignal<string>()
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()

  const list = createMemo(() => (props.request.intent === "list" && props.request.target ? matches() : props.schedules))
  const historySchedules = createMemo(() =>
    props.request.intent === "history" && props.request.target ? matches() : props.schedules,
  )

  const describe = (cause: unknown) => (cause instanceof Error ? cause.message : "The server refused the request")

  onMount(() => {
    if (props.request.intent !== "history") return
    const targets = historySchedules()
    if (targets.length === 0) return
    let cancelled = false
    setLoadingHistory(true)
    void Promise.all(
      targets.map(async (info) => {
        const result = await props.sdk.api.schedule.runs({ scheduleID: info.id, limit: "25" }).catch(() => [])
        return [info.id, result] as const
      }),
    )
      .then((entries) => {
        if (cancelled) return
        setRuns(Object.fromEntries(entries))
        setLoadingHistory(false)
      })
      .catch((cause) => {
        if (cancelled) return
        setHistoryError(describe(cause))
        setLoadingHistory(false)
      })
    return () => {
      cancelled = true
    }
  })

  const confirm = async () => {
    const info = selected()
    if (!info || busy()) return
    setBusy(true)
    setError(undefined)
    try {
      if (props.request.intent === "pause") await props.sdk.api.schedule.pause({ scheduleID: info.id })
      else if (props.request.intent === "resume") await props.sdk.api.schedule.resume({ scheduleID: info.id })
      else if (props.request.intent === "delete") await props.sdk.api.schedule.remove({ scheduleID: info.id })
      else if (props.request.intent === "run") await props.sdk.api.schedule.run({ scheduleID: info.id })
      else return
      dialog.close()
      showToast({
        variant: "success",
        icon: "circle-check",
        title: successMessage(props.request.intent, info.title),
      })
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setBusy(false)
    }
  }

  const openEditor = (info?: ScheduleInfo) => {
    if (props.request.intent === "update" && info) {
      props.onOpenEditor(info, draftForUpdate(info, props.request))
      return
    }
    props.onOpenEditor(info, info ? undefined : props.draft)
  }

  const choose = (info: ScheduleInfo) => {
    if (props.request.intent === "update") {
      openEditor(info)
      return
    }
    setSelected(info)
  }

  const historyEntries = createMemo(() =>
    historySchedules()
      .flatMap((schedule) => (runs()[schedule.id] ?? []).map((run) => ({ schedule, run })))
      .sort((left, right) => right.run.time.started - left.run.time.started)
      .slice(0, 100),
  )

  const showSelection = () =>
    selected() !== undefined &&
    (props.request.intent === "pause" ||
      props.request.intent === "resume" ||
      props.request.intent === "delete" ||
      props.request.intent === "run")

  const updateNeedsReview = () => props.request.intent === "update" && !!props.request.clarify
  const needsEditor = () =>
    props.request.intent === "create" ||
    (props.request.intent === "update" &&
      (updateNeedsReview() || (candidates().length === 0 && !props.request.target)))

  return (
    <div data-owns-escape data-slot="schedule-command-dialog" class="contents">
      <Dialog fit size="large" preventBackdropDismiss>
        <DialogHeader hideClose>
          <DialogTitleGroup
            title={actionTitle(props.request.intent)}
            description={
              props.request.intent === "list"
                ? "Schedules saved on this server. Open one to edit it, or create a new schedule."
                : props.request.intent === "history"
                  ? "Execution history is newest first. It is loaded from the schedule's own run log."
                  : "Review the interpreted request before anything changes."
            }
          />
          <button
            type="button"
            aria-label="Close"
            disabled={busy()}
            onClick={() => dialog.close()}
            class="ml-auto flex size-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-border-focus disabled:opacity-50"
          >
            <Icon name="close" />
          </button>
        </DialogHeader>

        <DialogBody class="min-h-0 flex-1 overflow-y-auto px-4 pb-2">
          <Show when={props.request.clarify}>
            {(message) => (
              <div
                role="status"
                class="mb-3 rounded-lg border border-v2-state-border-warning bg-v2-state-bg-warning px-3 py-2 text-xs text-v2-state-fg-warning"
              >
                {message()}
              </div>
            )}
          </Show>

          <Show when={error()}>
            {(message) => (
              <div
                role="alert"
                class="mb-3 rounded-lg border border-v2-state-border-danger bg-v2-state-bg-danger px-3 py-2 text-xs text-v2-state-fg-danger"
              >
                {message()}
              </div>
            )}
          </Show>

          <Show when={showSelection() && selected()}>
            {(info) => (
              <div class="rounded-lg border border-v2-border-border-muted bg-v2-background-bg-layer-02 px-4 py-3">
                <div class="text-sm font-semibold text-v2-text-text-base">{info().title}</div>
                <p class="mt-1 line-clamp-2 text-xs text-v2-text-text-muted">{info().prompt}</p>
                <dl class="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  <div>
                    <dt class="text-[10px] uppercase tracking-wide text-v2-text-text-muted">Status</dt>
                    <dd class="text-v2-text-text-base">{statusLabel(statusOf(info()))}</dd>
                  </div>
                  <div>
                    <dt class="text-[10px] uppercase tracking-wide text-v2-text-text-muted">Cadence</dt>
                    <dd class="text-v2-text-text-base">{cadence(info())}</dd>
                  </div>
                  <div>
                    <dt class="text-[10px] uppercase tracking-wide text-v2-text-text-muted">Project</dt>
                    <dd class="truncate text-v2-text-text-base">{projectNameOf(info(), props.projects)}</dd>
                  </div>
                  <div>
                    <dt class="text-[10px] uppercase tracking-wide text-v2-text-text-muted">Agent</dt>
                    <dd class="text-v2-text-text-base">{info().agent ?? "Default"}</dd>
                  </div>
                </dl>
                <Show when={props.request.intent === "delete"}>
                  <p class="mt-3 text-xs text-[var(--v2-state-fg-danger)]">
                    Deleting removes this schedule and its run history. Conversations it created are kept.
                  </p>
                </Show>
              </div>
            )}
          </Show>

          <Show
            when={
              (props.request.intent === "pause" ||
                props.request.intent === "resume" ||
                props.request.intent === "delete" ||
                props.request.intent === "run") &&
              !showSelection()
            }
          >
            <div class="mb-2 text-xs text-v2-text-text-muted">
              {candidates().length > 0 ? "Choose a schedule" : "No schedule matches that name."}
            </div>
          </Show>

          <Show
            when={
              props.request.intent === "pause" ||
              props.request.intent === "resume" ||
              props.request.intent === "delete" ||
              props.request.intent === "run" ||
              (props.request.intent === "update" && !updateNeedsReview()) ||
              props.request.intent === "list"
            }
          >
            <Show
              when={candidates().length > 0}
              fallback={
                <p class="px-1 py-4 text-center text-xs text-v2-text-text-muted">
                  {props.request.intent === "list" && !props.request.target
                    ? "No schedules saved yet."
                    : "No schedule matches that name."}
                </p>
              }
            >
              <ul class="divide-y divide-border-weak-base overflow-hidden rounded-lg border border-v2-border-border-muted">
                <For each={props.request.intent === "list" ? list() : candidates()}>
                  {(info) => (
                    <li class="flex items-center gap-3 px-3 py-2.5 hover:bg-v2-background-bg-layer-02">
                      <button
                        type="button"
                        class="min-w-0 flex-1 text-left"
                        onClick={() => choose(info)}
                        disabled={busy()}
                      >
                        <span class="block truncate text-sm font-medium text-v2-text-text-base">{info.title}</span>
                        <span class="mt-0.5 block truncate text-[11px] text-v2-text-text-muted">
                          {statusLabel(statusOf(info))} · {cadence(info)} · {projectNameOf(info, props.projects)}
                        </span>
                      </button>
                      <Show when={props.request.intent === "list"}>
                        <Button variant="ghost" size="small" onClick={() => openEditor(info)} disabled={busy()}>
                          Edit
                        </Button>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>

          <Show when={props.request.intent === "history"}>
            <Show when={loadingHistory()} fallback={null}>
              <p class="px-1 py-4 text-xs text-v2-text-text-muted">Loading run history…</p>
            </Show>
            <Show when={historyError()}>
              {(message) => <p class="px-1 py-4 text-xs text-[var(--v2-state-fg-danger)]">{message()}</p>}
            </Show>
            <Show when={!loadingHistory() && !historyError()}>
              <Show
                when={historyEntries().length > 0}
                fallback={
                  <p class="px-1 py-6 text-center text-xs text-v2-text-text-muted">
                    {props.request.target && historySchedules().length === 0
                      ? `No schedule named “${props.request.target}” was found.`
                      : "No execution history yet."}
                  </p>
                }
              >
                <ul class="divide-y divide-border-weak-base overflow-hidden rounded-lg border border-v2-border-border-muted">
                  <For each={historyEntries()}>
                    {(entry) => (
                      <li class="px-3 py-2.5">
                        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span class={`text-xs font-medium ${runTone(entry.run.status)}`}>
                            {runStatusLabel(entry.run.status)}
                          </span>
                          <span class="truncate text-sm font-medium text-v2-text-text-base">{entry.schedule.title}</span>
                        </div>
                        <div class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-v2-text-text-muted">
                          <span>{new Date(entry.run.time.started).toLocaleString()}</span>
                          <span>{entry.run.trigger}</span>
                          <span>Attempt {entry.run.attempt}</span>
                        </div>
                        <Show when={entry.run.error}>
                          <p class="mt-1 text-[11px] text-[var(--v2-state-fg-danger)]">{entry.run.error}</p>
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </Show>
          </Show>

          <Show when={needsEditor()}>
            <div class="mt-3 rounded-lg border border-v2-border-border-muted bg-v2-background-bg-layer-02 px-4 py-3 text-xs text-v2-text-text-muted">
              {props.request.intent === "create"
                ? "Review the interpreted name, prompt, and cadence in the existing schedule form."
                : props.request.target
                  ? `No schedule named “${props.request.target}” was found.`
                  : "Review the interpreted changes in the existing schedule form."}
            </div>
          </Show>
        </DialogBody>

        <DialogFooter>
          <Show
            when={showSelection()}
            fallback={
              <>
                <Show when={needsEditor()}>
                  <Button variant="secondary" onClick={() => openEditor()}>
                    Open editor
                  </Button>
                </Show>
                <Show when={props.request.intent === "list" || props.request.intent === "history"}>
                  <Button variant="secondary" icon="plus" onClick={() => openEditor()}>
                    New schedule
                  </Button>
                </Show>
                <Button variant="ghost" onClick={() => dialog.close()}>
                  Close
                </Button>
              </>
            }
          >
            <Button variant="ghost" onClick={() => dialog.close()} disabled={busy()}>
              Cancel
            </Button>
            <Button
              variant={props.request.intent === "delete" ? "danger" : "primary"}
              onClick={() => void confirm()}
              loading={busy()}
              disabled={busy()}
            >
              {props.request.intent === "pause"
                ? "Pause"
                : props.request.intent === "resume"
                  ? "Resume"
                  : props.request.intent === "delete"
                    ? "Delete"
                    : "Run now"}
            </Button>
          </Show>
        </DialogFooter>
      </Dialog>
    </div>
  )
}

