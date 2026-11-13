import { For, Show, createEffect, createMemo, createSignal, on, type Component } from "solid-js"
import type { RequirementClarification } from "@openbots/client/promise"
import { Button } from "@openbots/ui/button"
import { GlobalDialog } from "@openbots/ui/global-dialog"
import { TextInput } from "@openbots/ui/text-input"
import type { createRequirementRequest } from "./requirement"

type Model = ReturnType<typeof createRequirementRequest>

type Question = RequirementClarification["questions"][number]

type Draft = { values: string[]; text: string; skipped: boolean }

type Answer = { skipped: boolean; values: string[] }

const blank = (): Draft => ({ values: [], text: "", skipped: false })

/**
 * Clarification for the request that is currently withheld.
 *
 * The questions arrive as a form in the shared dialog surface, so this is the same centred panel,
 * scrim, focus trap and Escape handling as every other OpenBots dialog. Essentials must be answered
 * before Submit is available; optional questions can be skipped. Nothing here approves work:
 * submitting only satisfies the readiness gate, and permissions are still asked for separately.
 *
 * A question the project can already answer arrives with the server's `suggestedDefault` filled in.
 * The client never derives that itself, so a release target the server did not suggest is never
 * guessed from the working branch.
 */
export const SessionRequirementDock: Component<{
  model: Model
  onSubmit: () => void
}> = (props) => {
  const [drafts, setDrafts] = createSignal<Record<string, Draft>>({})
  // A field is only criticised after the person has left it, never while they are still typing.
  const [reviewed, setReviewed] = createSignal<ReadonlySet<string>>(new Set())
  // A cancelled request keeps its notice for review, but the panel can then be put away.
  const [dismissed, setDismissed] = createSignal(false)

  const view = createMemo(() => props.model.state())

  const questions = createMemo(() => view()?.questions ?? [])

  const decided = createMemo(() => new Map((view()?.decisions ?? []).map((item) => [item.questionID, item.answer])))

  const open = createMemo(() => {
    const current = view()

    return current !== undefined && !current.executable && !dismissed()
  })

  // A newer round of questions is a new panel, even if the previous one was put away.
  createEffect(
    on(
      () => view()?.version,
      () => setDismissed(false),
    ),
  )

  const cancelled = () => view()?.state === "cancelled"

  /** Answers already recorded cannot be changed while a save is in flight or after a cancellation. */
  const locked = () => props.model.busy() || cancelled()

  /** The untouched suggestion the project supplied for this question, if it supplied one. */
  const suggestion = (question: Question) => {
    if (drafts()[question.id] !== undefined) return undefined
    const suggested = question.suggestedDefault?.trim()

    return suggested !== undefined && suggested.length > 0 ? suggested : undefined
  }

  const draftFor = (question: Question): Draft => drafts()[question.id] ?? { ...blank(), text: suggestion(question) ?? "" }

  const update = (id: string, next: Partial<Draft>) =>
    setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? blank()), ...next } }))

  const review = (id: string) => setReviewed((current) => new Set([...current, id]))

  const answerOf = (question: Question): Answer => {
    const entry = draftFor(question)

    if (entry.skipped) return { skipped: true, values: [] }

    if (entry.values.length > 0) return { skipped: false, values: entry.values }

    const text = entry.text.trim()

    return { skipped: false, values: text.length > 0 ? [text] : [] }
  }

  const unanswered = (question: Question) => {
    if (!question.essential || decided().has(question.id)) return false

    return answerOf(question).values.length === 0
  }

  const missing = createMemo(() => questions().filter(unanswered))

  const invalid = (question: Question) => unanswered(question) && reviewed().has(question.id)

  const close = () => {
    if (props.model.busy()) return

    // There is nothing left to cancel once the request is cancelled, so closing only puts it away.
    if (cancelled()) {
      setDismissed(true)

      return
    }

    void props.model.cancel()
  }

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
        <GlobalDialog
          open={open()}
          onOpenChange={(next) => {
            if (!next) close()
          }}
          variant="form"
          size="large"
          tone="brand"
          dismissible={!props.model.busy()}
          dataComponent="session-requirement-dock"
          title="Clarify before work starts"
          description={state().request}
          footer={
            <>
              <div class="flex flex-1 items-center" aria-live="polite">
                <Show when={missing().length > 0}>
                  <span class="text-11-regular text-text-weak">
                    {missing().length} required {missing().length === 1 ? "answer" : "answers"} still needed
                  </span>
                </Show>
              </div>
              <Button variant="secondary" disabled={locked()} onClick={close}>
                Cancel request
              </Button>
              <Button
                variant="primary"
                disabled={locked() || missing().length > 0}
                loading={props.model.busy()}
                onClick={submit}
              >
                Submit answers
              </Button>
            </>
          }
        >
          <div class="flex flex-col gap-3" aria-busy={props.model.busy()}>
            <Show when={state().reasons.length > 0}>
              <ul class="m-0 flex flex-col gap-1 pl-4 text-12-regular text-text-weak">
                <For each={state().reasons}>{(reason) => <li>{reason.detail}</li>}</For>
              </ul>
            </Show>

            <Show when={props.model.failed()}>
              <div class="flex items-center gap-2 text-12-regular text-text-weak">
                <span role="alert">Clarification could not be loaded.</span>
                <Button variant="ghost" size="small" onClick={() => void props.model.load()}>
                  Retry
                </Button>
              </div>
            </Show>

            <Show when={props.model.loading()}>
              <span class="text-12-regular text-text-weak" aria-live="polite">
                Loading clarification…
              </span>
            </Show>

            <Show when={cancelled()}>
              <span class="text-12-regular text-text-weak">
                This request was cancelled, so none of its work will run.
              </span>
            </Show>

            <For each={questions()}>
              {(question) => {
                const settled = () => decided().get(question.id)
                const entry = () => draftFor(question)
                const inputID = `clarification-${question.id}`
                const helperID = `${inputID}-helper`
                const errorID = `${inputID}-error`
                const recommended = () => question.choices.find((choice) => choice.recommended)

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
                    class="flex flex-col gap-2 rounded-[8px] border border-border-weak-base p-3"
                  >
                    <div class="flex flex-col gap-1">
                      <label for={inputID} class="text-13-medium text-text-base">
                        {question.text}
                        <Show when={!question.essential}>
                          <span class="ml-1 text-11-regular text-text-weak">(optional)</span>
                        </Show>
                      </label>
                      <span id={helperID} class="text-11-regular text-text-weak">
                        {question.reason}
                      </span>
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
                          <Show when={recommended()}>
                            {(choice) => (
                              <span class="text-11-regular text-text-weak">
                                This project suggests {choice().label}.
                              </span>
                            )}
                          </Show>
                        </Show>

                        <TextInput
                          id={inputID}
                          value={entry().text}
                          placeholder={question.choices.length > 0 ? "Or describe your answer" : "Your answer"}
                          invalid={invalid(question)}
                          aria-invalid={invalid(question)}
                          aria-describedby={invalid(question) ? `${helperID} ${errorID}` : helperID}
                          onInput={(event) => update(question.id, { text: event.currentTarget.value })}
                          onBlur={() => review(question.id)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") submit()
                          }}
                        />

                        <Show when={suggestion(question)}>
                          {(suggested) => (
                            <span class="text-11-regular text-text-weak">
                              Filled in from this project: {suggested()}. Change it if it is not what you want.
                            </span>
                          )}
                        </Show>

                        <Show when={invalid(question)}>
                          <span id={errorID} role="alert" class="text-11-regular text-text-feedback-error">
                            Answer this question before you submit.
                          </span>
                        </Show>

                        <Show
                          when={question.essential}
                          fallback={<span class="text-11-regular text-text-weak">This question does not block work.</span>}
                        >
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
                    </Show>
                  </div>
                )
              }}
            </For>
          </div>
        </GlobalDialog>
      )}
    </Show>
  )
}
