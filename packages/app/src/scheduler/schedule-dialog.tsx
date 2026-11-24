import { createEffect, createSignal, For, onCleanup, Show } from "solid-js"
import type { AgentInfo, ModelInfo, ProjectV2Info, ScheduleInfo } from "@openbots/client/promise"
import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import type { ServerSDK } from "@/runtime/server/client"
import {
  dirtyDraft,
  draftFields,
  draftFrom,
  emptyDraft,
  kindOf,
  parseModel,
  scheduleTemplates,
  type Draft,
} from "./model"
import "./schedule-dialog.css"

const control =
  "mt-1 w-full rounded-lg border border-v2-border-border-muted bg-v2-background-bg-base px-3 py-2 text-sm text-v2-text-text-base outline-none placeholder:text-v2-text-text-muted focus:border-[var(--v2-border-border-focus)]"
const labelClass = "text-xs font-medium text-v2-text-text-base"

/**
 * Create and edit share one dialog. The scheduler API stores one wall-clock prompt per schedule; run
 * history, not the schedule, holds attempt state, so there is no retry-policy or knowledge field here.
 */
export function DialogSchedule(props: {
  sdk: ServerSDK
  schedule?: ScheduleInfo
  /** Prefill for a new schedule, normally interpreted from a /schedule request. */
  draft?: Draft
  projects: ReadonlyArray<ProjectV2Info>
  onSaved: () => void | Promise<void>
}) {
  const dialog = useDialog()
  const initial = props.draft ?? (props.schedule ? draftFrom(props.schedule) : emptyDraft(props.projects[0]?.id ?? ""))
  const [draft, setDraft] = createSignal<Draft>(initial)
  const [agents, setAgents] = createSignal<ReadonlyArray<AgentInfo>>([])
  const [models, setModels] = createSignal<ReadonlyArray<ModelInfo>>([])
  const [loadingCatalogs, setLoadingCatalogs] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [formError, setFormError] = createSignal<string>()
  const [confirmDiscard, setConfirmDiscard] = createSignal(false)

  const project = () => props.projects.find((item) => item.id === draft().projectID)
  const folder = () => project()?.defaultRoot ?? project()?.roots[0]
  const dirty = () => dirtyDraft(draft(), initial)

  // Agent and model catalogs are directory-scoped, so they follow the chosen project.
  createEffect(() => {
    const directory = folder()
    if (!directory) {
      setAgents([])
      setModels([])
      setLoadingCatalogs(false)
      return
    }
    let cancelled = false
    setLoadingCatalogs(true)
    const location = { location: { directory } }
    void Promise.all([
      props.sdk.api.agent.list(location).then((value) => value.data).catch(() => []),
      props.sdk.api.model.list(location).then((value) => value.data).catch(() => []),
    ]).then(([nextAgents, nextModels]) => {
      if (cancelled) return
      setAgents(nextAgents)
      setModels(nextModels)
      setLoadingCatalogs(false)
    })
    onCleanup(() => {
      cancelled = true
    })
  })

  const describe = (cause: unknown) => (cause instanceof Error ? cause.message : "The server refused the request")

  const requestClose = () => {
    if (saving()) return
    if (dirty()) return setConfirmDiscard(true)
    dialog.close()
  }

  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return
    event.preventDefault()
    event.stopPropagation()
    if (confirmDiscard()) return setConfirmDiscard(false)
    requestClose()
  }

  const save = async () => {
    if (saving()) return
    const value = draft()
    const fields = draftFields(value)
    if (!fields.ok) return setFormError(fields.message)
    setFormError(undefined)
    setSaving(true)
    try {
      const model = value.model ? parseModel(value.model) : undefined
      if (value.id) {
        await props.sdk.api.schedule.update({
          scheduleID: value.id,
          id: value.id,
          ...fields.value,
          agent: value.agent || null,
          model: model ?? null,
          projectID: value.projectID || null,
        })
      } else {
        await props.sdk.api.schedule.create({
          ...fields.value,
          ...(value.agent ? { agent: value.agent as AgentInfo["id"] } : {}),
          ...(model ? { model } : {}),
          ...(value.projectID ? { projectID: value.projectID as ProjectV2Info["id"] } : {}),
        })
      }
      dialog.close()
      void props.onSaved()
    } catch (cause) {
      setFormError(describe(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div data-owns-escape class="contents" onKeyDown={onEscape}>
      <Dialog fit size="large" preventBackdropDismiss>
        <form
          data-slot="schedule-dialog"
          class="flex min-h-0 w-full flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <DialogHeader hideClose>
            <DialogTitleGroup
              title={props.schedule ? "Edit schedule" : "New schedule"}
              description={
                props.schedule
                  ? "Update the prompt, project, agent, or cadence. Saving applies to the next run."
                  : "Save a prompt to run on a clock. Runs use the project's folder and the normal approval rules."
              }
            />
            <button
              type="button"
              aria-label="Close"
              disabled={saving()}
              onClick={requestClose}
              class="ml-auto flex size-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-border-focus disabled:opacity-50"
            >
              <Icon name="close" />
            </button>
          </DialogHeader>

          <DialogBody class="min-h-0 flex-1 overflow-y-auto px-4 pb-1">
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="block sm:col-span-2">
                <span class={labelClass}>Schedule name</span>
                <input
                  autofocus
                  class={control}
                  value={draft().title}
                  placeholder="Morning test sweep"
                  aria-required="true"
                  aria-invalid={formError() ? "true" : undefined}
                  aria-describedby={formError() ? "schedule-form-error" : undefined}
                  onInput={(event) => setDraft({ ...draft(), title: event.currentTarget.value })}
                />
              </label>

              <label class="block">
                <span class={labelClass}>Project</span>
                <select
                  class={control}
                  value={draft().projectID}
                  aria-required="true"
                  onChange={(event) => setDraft({ ...draft(), projectID: event.currentTarget.value, agent: "", model: "" })}
                >
                  <option value="">Choose a project</option>
                  <For each={props.projects}>
                    {(item) => <option value={item.id}>{item.name}</option>}
                  </For>
                </select>
              </label>

              <div class="block">
                <span class={labelClass}>Folder</span>
                <div
                  class="mt-1 flex min-h-9 w-full items-center truncate rounded-lg border border-v2-border-border-muted bg-v2-background-bg-layer-02 px-3 py-2 text-sm text-v2-text-text-muted"
                  title={folder() ?? "The selected project has no root folder"}
                >
                  {folder() ?? "Project folder"}
                </div>
                <span class="mt-1 block text-[11px] text-v2-text-text-muted">The project's root folder. Runs execute here.</span>
              </div>

              <label class="block sm:col-span-2">
                <span class={labelClass}>Prompt / instructions</span>
                <textarea
                  class={`${control} min-h-28 resize-y`}
                  value={draft().prompt}
                  placeholder="Run the unit tests, fix any failure, and summarize what changed."
                  aria-required="true"
                  onInput={(event) => setDraft({ ...draft(), prompt: event.currentTarget.value })}
                />
              </label>

              <label class="block">
                <span class={labelClass}>Agent</span>
                <select
                  class={control}
                  value={draft().agent}
                  disabled={loadingCatalogs()}
                  onChange={(event) => setDraft({ ...draft(), agent: event.currentTarget.value })}
                >
                  <option value="">Default agent</option>
                  <For each={agents()}>{(agent) => <option value={agent.id}>{agent.name}</option>}</For>
                </select>
              </label>

              <label class="block">
                <span class={labelClass}>Model</span>
                <select
                  class={control}
                  value={draft().model}
                  disabled={loadingCatalogs()}
                  onChange={(event) => setDraft({ ...draft(), model: event.currentTarget.value })}
                >
                  <option value="">Default model</option>
                  <For each={models()}>
                    {(model) => <option value={`${model.providerID}/${model.id}`}>{model.name}</option>}
                  </For>
                </select>
              </label>

              <label class="block">
                <span class={labelClass}>Repeat type</span>
                <select
                  class={control}
                  value={draft().kind}
                  onChange={(event) => setDraft({ ...draft(), kind: kindOf(event.currentTarget.value) })}
                >
                  <option value="interval">Fixed interval</option>
                  <option value="cron">Cron expression</option>
                  <option value="once">Once</option>
                </select>
              </label>

              <label class="block">
                <span class={labelClass}>Timezone</span>
                <input
                  class={control}
                  value={draft().timezone}
                  placeholder="Europe/Berlin"
                  aria-required="true"
                  onInput={(event) => setDraft({ ...draft(), timezone: event.currentTarget.value })}
                />
                <span class="mt-1 block text-[11px] text-v2-text-text-muted">IANA zone name. Cron fields use this clock.</span>
              </label>

              <Show when={draft().kind === "interval"}>
                <label class="block">
                  <span class={labelClass}>Minutes between runs</span>
                  <input
                    class={control}
                    type="number"
                    min="1"
                    step="1"
                    value={draft().everyMinutes}
                    aria-required="true"
                    onInput={(event) => setDraft({ ...draft(), everyMinutes: event.currentTarget.value })}
                  />
                </label>
              </Show>

              <Show when={draft().kind === "cron"}>
                <label class="block sm:col-span-2">
                  <span class={labelClass}>Common schedule</span>
                  <select
                    class={control}
                    value={scheduleTemplates.find((template) => template.cron === draft().cron)?.id ?? ""}
                    onChange={(event) => {
                      const template = scheduleTemplates.find((item) => item.id === event.currentTarget.value)
                      if (!template) return
                      setDraft({ ...draft(), cron: template.cron })
                    }}
                  >
                    <option value="">Custom cron expression</option>
                    <For each={scheduleTemplates}>{(template) => <option value={template.id}>{template.label}</option>}</For>
                  </select>
                  <span class="mt-1 block text-[11px] text-v2-text-text-muted">
                    Daily, weekly and monthly choices write a valid five-field expression.
                  </span>
                </label>

                <label class="block sm:col-span-2">
                  <span class={labelClass}>Cron expression</span>
                  <input
                    class={control}
                    value={draft().cron}
                    placeholder="0 9 * * 1-5"
                    aria-required="true"
                    onInput={(event) => setDraft({ ...draft(), cron: event.currentTarget.value })}
                  />
                  <span class="mt-1 block text-[11px] text-v2-text-text-muted">
                    Five fields: minute, hour, day of month, month, day of week. Weekdays at 09:00 is 0 9 * * 1-5.
                  </span>
                </label>
              </Show>

              <Show when={draft().kind === "once"}>
                <label class="block">
                  <span class={labelClass}>Run at</span>
                  <input
                    class={control}
                    type="datetime-local"
                    value={draft().at}
                    aria-required="true"
                    onInput={(event) => setDraft({ ...draft(), at: event.currentTarget.value })}
                  />
                </label>
              </Show>
            </div>

            <Show when={formError()}>
              {(message) => (
                <div
                  id="schedule-form-error"
                  role="alert"
                  class="mt-3 rounded-lg border border-v2-state-border-danger bg-v2-state-bg-danger px-3 py-2 text-xs text-v2-state-fg-danger"
                >
                  {message()}
                </div>
              )}
            </Show>
          </DialogBody>

          <DialogFooter>
            <Show
              when={confirmDiscard()}
              fallback={
                <>
                  <Button type="button" variant="ghost" onClick={requestClose} disabled={saving()}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" loading={saving()} disabled={saving()}>
                    {props.schedule ? "Save changes" : "Create schedule"}
                  </Button>
                </>
              }
            >
              <span class="mr-auto text-xs text-v2-text-text-muted">Discard unsaved changes?</span>
              <Button type="button" variant="secondary" onClick={() => setConfirmDiscard(false)}>
                Keep editing
              </Button>
              <Button type="button" variant="danger" onClick={() => dialog.close()}>
                Discard
              </Button>
            </Show>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  )
}
