import { For, Show, createMemo, createSignal, type Component } from "solid-js"
import { Button } from "@openbots/ui/button"
import { DockShell, DockTray } from "@openbots/ui/dock-surface"
import { TextInput } from "@openbots/ui/text-input"
import type { RequirementClarification } from "@openbots/client/promise"
import type { createRequirementRequest } from "./requirement"

type Model = ReturnType<typeof createRequirementRequest>

type Draft = { values: string[]; text: string; skipped: boolean }

const draft = (): Draft => ({ values: [], text: "", skipped: false })

/**
 * Inline clarification for the request that is currently withheld.
 *
 * Essentials must be answered before Submit is available; optional questions can be skipped, and
 * every question keeps its suggestion as a suggestion. Nothing here approves work: submitting only
 * satisfies the readiness gate, and permissions are still asked for separately.
 */
export const SessionRequirementDock: Component<{
  model: Model
  onSubmit: () => void
}> = (props) => {
  const [drafts, setDrafts] = createSignal<Record<string, Draft>>({})

  const view = createMemo(() => props.model.state())

  const questions = createMemo(() => view()?.questions ?? [])

  const decided = createMemo(() => new Map((view()?.decisions ?? []).map((item) => [item.questionID, item.answer])))

  const draftFor = (id: string) => drafts()[id] ?? draft()

  const update = (id: string, next: Partial<Draft>) =>
    setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? draft()), ...next } }))

  const answerOf = (question: RequirementClarification["questions"][number]) => {
    const entry = draftFor(question.id)
    if (entry.skipped) return { skipped: true, values: [] as string[] }
    if (entry.values.length > 0) return { skipped: false, values: entry.values }
    const text = entry.text.trim()
    return { skipped: false, values: text.length > 0 ? [text] : [] }
  }

  const missing = createMemo(() =>
    questions().filter((question) => {
      if (!question.essential) return false
      if (decided().has(question.id)) return false
      return answerOf(question).values.length === 0
    }),
  )

  const submit = () => {
    const current = view()
    if (current === undefined || props.model.busy() || missing().length > 0) return
    const answers = questions()
      .filter((question) => !decided().has(question.id))
      .map((question) => ({ questionID: question.id, ...answerOf(question) }))
      .filter((answer) => answer.skipped || answer.values.length > 0)
    if (answers.length === 0) return
    void props.model.answer(answers).then((result) => {
      // Execution resumes only once the stored specification is executable; the server decides that.
      if (result?.executable) props.onSubmit()
    })
  }

  return (
    <Show when={view()}>
      {(state) => (
        <section
          data-component="session-requirement-dock"
          aria-label="Requirement clarification"
          aria-busy={props.model.busy()}
        >
          <DockShell>
            <div class="flex flex-col gap-3 p-3">
              <div class="flex flex-col gap-1">
                <span class="text-13-medium text-text-strong">Clarify before work starts</span>
                <span class="text-12-regular text-text-weak">{state().request}</span>
                <Show when={state().reasons.length > 0}>
                  <ul class="m-0 flex flex-col gap-1 pl-4 text-12-regular text-text-weak">
                    <For each={state().reasons}>{(reason) => <li>{reason.detail}</li>}</For>
                  </ul>
                </Show>
              </div>

              <Show when={props.model.failed()}>
                <div class="flex items-center gap-2 text-12-regular text-text-weak">
                  <span>Clarification could not be loaded.</span>
                  <Button variant="ghost" size="small" onClick={() => void props.model.load()}>
                    Retry
                  </Button>
                </div>
              </Show>

              <Show when={props.model.loading()}>
                <span class="text-12-regular text-text-weak">Loading clarification…</span>
              </Show>

              <Show when={state().state === "cancelled"}>
                <span class="text-12-regular text-text-weak">
                  This request was cancelled, so none of its work will run.
                </span>
              </Show>

              <For each={questions()}>
                {(question) => {
                  const settled = () => decided().get(question.id)
                  const entry = () => draftFor(question.id)
                  const pick = (value: string) => {
                    const chosen = entry().values.includes(value)
                    update(question.id, {
                      skipped: false,
                      values: question.choices.length > 0 && !chosen ? [value] : chosen ? [] : [value],
                    })
                  }
                  return (
                    <div
                      data-question={question.id}
                      class="flex flex-col gap-2 rounded-[8px] border border-border-weak-base p-2"
                    >
                      <div class="flex flex-col gap-1">
                        <span class="text-13-medium text-text-base">
                          {question.text}
                          <Show when={!question.essential}>
                            <span class="ml-1 text-11-regular text-text-weak">(optional)</span>
                          </Show>
                        </span>
                        <span class="text-11-regular text-text-weak">{question.reason}</span>
                      </div>

                      <Show when={settled() !== undefined}>
                        <span class="text-12-regular text-text-base">Answered: {settled()}</span>
                      </Show>

                      <Show when={settled() === undefined}>
                        <Show when={entry().skipped}>
                          <span class="text-12-regular text-text-weak">Skipped</span>
                        </Show>

                        <Show when={!entry().skipped}>
                          <Show when={question.choices.length > 0}>
                            <div class="flex flex-wrap gap-2">
                              <For each={question.choices}>
                                {(choice) => (
                                  <button
                                    type="button"
                                    aria-pressed={entry().values.includes(choice.value)}
                                    classList={{
                                      "rounded-[6px] border px-2 py-1 text-12-regular transition-colors": true,
                                      "border-border-strong-base bg-background-strong-base text-text-strong":
                                        entry().values.includes(choice.value),
                                      "border-border-weak-base text-text-base hover:text-text-strong": !entry()
                                        .values.includes(choice.value),
                                    }}
                                    onClick={() => pick(choice.value)}
                                  >
                                    {choice.label}
                                  </button>
                                )}
                              </For>
                            </div>
                          </Show>

                          <TextInput
                            value={entry().text}
                            placeholder={question.choices.length > 0 ? "Or describe your answer" : "Your answer"}
                            onInput={(event) => update(question.id, { text: event.currentTarget.value })}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") submit()
                            }}
                          />
                        </Show>

                        <Show when={question.essential} fallback={<span class="text-11-regular text-text-weak">This question does not block work.</span>}>
                          <span class="text-11-regular text-text-weak">Required before work can start.</span>
                        </Show>

                        <Show when={!question.essential}>
                          <button
                            type="button"
                            class="self-start text-11-regular text-text-weak underline-offset-2 hover:text-text-strong"
                            onClick={() => update(question.id, { skipped: !entry().skipped, values: [], text: "" })}
                          >
                            {entry().skipped ? "Answer instead" : "Skip"}
                          </button>
                        </Show>
                      </Show>
                    </div>
                  )
                }}
              </For>
            </div>
          </DockShell>

          <DockTray attach="top">
            <div class="flex items-center gap-2" aria-live="polite">
              <Show when={missing().length > 0}>
                <span class="text-11-regular text-text-weak">
                  {missing().length} required {missing().length === 1 ? "answer" : "answers"} still needed
                </span>
              </Show>
            </div>
            <div class="flex items-center gap-2">
              <Button
                variant="ghost"
                size="small"
                disabled={props.model.busy() || state().state === "cancelled"}
                onClick={() => void props.model.cancel()}
              >
                Cancel request
              </Button>
              <Button
                variant="submit"
                size="small"
                disabled={props.model.busy() || missing().length > 0 || state().state === "cancelled"}
                onClick={submit}
              >
                {props.model.busy() ? "Saving…" : "Submit answers"}
              </Button>
            </div>
          </DockTray>
        </section>
      )}
    </Show>
  )
}
