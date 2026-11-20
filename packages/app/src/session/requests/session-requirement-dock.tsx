import { For, Show, createEffect, createMemo, createSignal, on, type Component } from "solid-js"
import type { RequirementClarification } from "@openbots/client/promise"
import { Button } from "@openbots/ui/button"
import { GlobalDialog } from "@openbots/ui/global-dialog"
import { RadioGroup, RadioItem } from "@openbots/ui/radio"
import { Textarea } from "@openbots/ui/textarea"
import type { createRequirementRequest } from "./requirement"
import "./session-requirement-dock.css"

type Model = ReturnType<typeof createRequirementRequest>

type Question = RequirementClarification["questions"][number]

/** The radio value for a free-form answer, which is not one of the choices the server supplied. */
const OTHER_ANSWER = "__clarification_other__"

type Draft = { values: string[]; text: string; other: boolean; skipped: boolean }

type Answer = { skipped: boolean; values: string[] }

const blank = (): Draft => ({ values: [], text: "", other: false, skipped: false })

/** The free-form answer, shared by a question without choices and the "Other" row of one with them. */
const AnswerField: Component<{
  id: string
  labelID: string
  helperID: string
  errorID: string
  invalid: boolean
  disabled: boolean
  text: string
  placeholder: string
  onInput: (value: string) => void
  onBlur: () => void
}> = (props) => (
  <Textarea
    id={props.id}
    rows={3}
    value={props.text}
    placeholder={props.placeholder}
    invalid={props.invalid}
    disabled={props.disabled}
    aria-labelledby={props.labelID}
    aria-invalid={props.invalid}
    aria-describedby={props.invalid ? `${props.helperID} ${props.errorID}` : props.helperID}
    onInput={(event) => props.onInput(event.currentTarget.value)}
    onBlur={() => props.onBlur()}
  />
)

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
 *
 * Choices are one real radio group per question: the whole row selects, arrow keys move between rows,
 * and the selected row is marked by its accent border and tint as well as its control, never by colour
 * alone. A free-form answer is either the only answer the question has, or the "Other" row of a
 * question with choices, where it needs text before the question counts as answered.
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

  /**
   * What the person is currently looking at. A suggestion the server offered as one of the choices
   * arrives as that choice already selected; anything else fills in the free-form answer.
   */
  const draftFor = (question: Question): Draft => {
    const stored = drafts()[question.id]
    if (stored !== undefined) return stored

    const suggested = question.suggestedDefault?.trim()
    if (suggested === undefined || suggested.length === 0) return blank()

    const choice = question.choices.find((item) => item.value === suggested || item.label === suggested)

    return choice === undefined
      ? { ...blank(), other: true, text: suggested }
      : { ...blank(), values: [choice.value] }
  }

  const update = (id: string, next: Partial<Draft>) =>
    setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? blank()), ...next } }))

  const review = (id: string) => setReviewed((current) => new Set([...current, id]))

  const answerOf = (question: Question): Answer => {
    const entry = draftFor(question)

    if (entry.skipped) return { skipped: true, values: [] }

    if (entry.values.length > 0) return { skipped: false, values: entry.values }

    // A question without choices is answered by its field; a question with choices only reaches here
    // through "Other", whose text is the answer.
    if (entry.other || question.choices.length === 0) {
      const text = entry.text.trim()

      return { skipped: false, values: text.length > 0 ? [text] : [] }
    }

    return { skipped: false, values: [] }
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
          description="Please answer the required question(s) so work can continue."
          icon={
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 3C16.97 3 21 6.58 21 11c0 4.42-4.03 8-9 8-.62 0-1.23-.05-1.81-.15L5 21l1.02-3.6C4.16 15.9 3 13.56 3 11c0-4.42 4.03-8 9-8Z"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linejoin="round"
              />
              <path
                d="M9.9 9.4a2.2 2.2 0 1 1 3.1 2c-.6.35-1 .9-1 1.6v.4"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
              />
              <circle cx="12" cy="16.4" r="1" fill="currentColor" />
            </svg>
          }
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
          <div
            class="flex flex-col gap-3"
            aria-busy={props.model.busy()}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.defaultPrevented) return
              // Enter belongs to the free-form field: there it starts a new line, and Ctrl/Cmd+Enter
              // submits. Anywhere else in the form Enter submits once every required answer is in.
              const target = event.target
              const typing = target instanceof HTMLElement && target.tagName === "TEXTAREA"
              if (typing && !(event.metaKey || event.ctrlKey)) return
              if (missing().length > 0 || props.model.busy()) return
              event.preventDefault()
              submit()
            }}
          >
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
              {(question, index) => {
                const settled = () => decided().get(question.id)
                const entry = () => draftFor(question)
                const inputID = `clarification-${question.id}`
                const titleID = `${inputID}-title`
                const helperID = `${inputID}-helper`
                const errorID = `${inputID}-error`
                const otherChosen = () => question.choices.length > 0 && entry().other
                let section: HTMLElement | undefined

                // Selecting "Other" is a request to describe the answer, so the field it reveals takes
                // focus. It only follows a change the person made, never the panel's first render.
                createEffect(
                  on(
                    otherChosen,
                    (chosen) => {
                      if (!chosen) return
                      setTimeout(() => section?.querySelector<HTMLTextAreaElement>("textarea")?.focus(), 0)
                    },
                    { defer: true },
                  ),
                )

                const pick = (value: string) => {
                  if (locked()) return

                  update(
                    question.id,
                    value === OTHER_ANSWER
                      ? { skipped: false, other: true, values: [] }
                      : { skipped: false, other: false, values: [value] },
                  )
                }

                return (
                  <section ref={section} data-question={question.id} class="clarification-question">
                    <div class="flex flex-col gap-1.5">
                      <div class="flex items-start gap-2">
                        <span class="clarification-index" aria-hidden="true">
                          {index() + 1}
                        </span>
                        <h3 id={titleID} class="m-0 flex-1 text-[14px] font-semibold leading-5 text-text-strong">
                          {question.text}
                          <Show when={!question.essential}>
                            <span class="ml-1.5 text-[12px] font-normal text-text-weak">(optional)</span>
                          </Show>
                        </h3>
                      </div>
                      <p id={helperID} class="m-0 pl-[26px] text-[12.5px] leading-[18px] text-text-weak">
                        {question.reason}
                      </p>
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
                          <RadioGroup
                            class="clarification-answers"
                            aria-labelledby={titleID}
                            aria-describedby={helperID}
                            value={otherChosen() ? OTHER_ANSWER : entry().values[0]}
                            onChange={(value) => pick(value)}
                            disabled={locked()}
                          >
                            <For each={question.choices}>
                              {(choice) => (
                                <RadioItem
                                  value={choice.value}
                                  label={choice.label}
                                  description={choice.recommended ? "Suggested for this project" : undefined}
                                />
                              )}
                            </For>
                            <div class="clarification-other" data-selected={otherChosen() ? "" : undefined}>
                              <RadioItem value={OTHER_ANSWER} label="Other — describe your answer" />
                              <Show when={otherChosen()}>
                                <div class="clarification-other-field">
                                  <AnswerField
                                    id={inputID}
                                    labelID={titleID}
                                    helperID={helperID}
                                    errorID={errorID}
                                    invalid={invalid(question)}
                                    disabled={locked()}
                                    text={entry().text}
                                    placeholder="Enter your answer or additional details..."
                                    onInput={(text) => update(question.id, { text })}
                                    onBlur={() => review(question.id)}
                                  />
                                </div>
                              </Show>
                            </div>
                          </RadioGroup>
                        </Show>

                        <Show when={question.choices.length === 0}>
                          <AnswerField
                            id={inputID}
                            labelID={titleID}
                            helperID={helperID}
                            errorID={errorID}
                            invalid={invalid(question)}
                            disabled={locked()}
                            text={entry().text}
                            placeholder="Your answer"
                            onInput={(text) => update(question.id, { text })}
                            onBlur={() => review(question.id)}
                          />
                        </Show>

                        <Show when={suggestion(question)}>
                          {(suggested) => (
                            <p class="clarification-note">
                              Filled in from this project: {suggested()}. Change it if it is not what you want.
                            </p>
                          )}
                        </Show>

                        <Show when={invalid(question)}>
                          <span id={errorID} role="alert" class="text-11-regular text-text-feedback-error">
                            Answer this question before you submit.
                          </span>
                        </Show>

                        <Show
                          when={question.essential}
                          fallback={<p class="clarification-note">This question does not block work.</p>}
                        >
                          <p class="clarification-note">
                            <span aria-hidden="true" class="clarification-required">
                              *
                            </span>
                            Required before work can start.
                          </p>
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
                  </section>
                )
              }}
            </For>
          </div>
        </GlobalDialog>
      )}
    </Show>
  )
}
