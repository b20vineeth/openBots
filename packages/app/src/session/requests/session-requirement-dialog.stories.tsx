import type { RequirementClarification, RequirementPrompt } from "@openbots/client/promise"
import { Button } from "@openbots/ui/button"
import { createSignal } from "solid-js"
import type { createRequirementRequest } from "./requirement"
import { SessionRequirementDock } from "./session-requirement-dock"

type Model = ReturnType<typeof createRequirementRequest>

const choice = (value: string, label: string, recommended = false) => ({ value, label, recommended })

const question = (prompt: Partial<RequirementPrompt> & Pick<RequirementPrompt, "id" | "text">): RequirementPrompt => ({
  reason: "The request does not say.",
  choices: [],
  essential: true,
  affects: [],
  ...prompt,
})

const clarification = (
  overrides: Partial<RequirementClarification> = {},
  questions: RequirementPrompt[] = [],
): RequirementClarification => ({
  request: "Add a checkout API that charges customers in their own currency.",
  version: 1,
  round: 1,
  maxRounds: 3,
  state: "awaiting_user",
  classification: "missing_information",
  readiness: "CLARIFICATION_REQUIRED",
  objective: "Add a checkout API",
  functional: [],
  nonfunctional: [],
  constraints: [],
  assumptions: [],
  criteria: [],
  questions,
  decisions: [],
  outOfScope: [],
  reasons: [],
  executable: false,
  specID: "spec_story",
  sessionID: "ses_story",
  ...overrides,
})

/** A server-free stand-in for the clarification model, so the panel renders without a Session. */
function modelOf(initial: RequirementClarification): Model {
  const [state, setState] = createSignal<RequirementClarification | undefined>(initial)

  return {
    state,
    loading: () => false,
    failed: () => false,
    busy: () => false,
    pending: () => {
      const current = state()

      return current !== undefined && !current.executable
    },
    load: async () => {},
    answer: async (answers) => {
      const current = state()

      if (current === undefined) return

      const next: RequirementClarification = {
        ...current,
        decisions: [
          ...current.decisions,
          ...answers.map((answer) => ({
            questionID: answer.questionID,
            answer: answer.values.join(", "),
            decidedAt: 1_760_000_000_000,
          })),
        ],
        state: "ready_for_review",
        readiness: "READY",
        executable: true,
      }

      setState(next)

      return next
    },
    cancel: async () => {
      const current = state()

      if (current === undefined) return
      setState({ ...current, state: "cancelled" })
    },
  }
}

/** The model is a value of the panel's own scope, not a prop getter that would rebuild it on every read. */
function Panel(props: { request: RequirementClarification }) {
  const model = modelOf(props.request)

  return (
    <div class="min-h-[640px] p-6">
      <Button variant="secondary" onClick={() => void model.load()}>
        Background action
      </Button>
      <SessionRequirementDock model={model} onSubmit={() => {}} />
    </div>
  )
}

const payment = clarification({ version: 1 }, [
  question({
    id: "q_payment",
    text: "Which payment provider should the API use?",
    reason: "The provider decides which SDK and webhook format the code needs.",
    choices: [choice("stripe", "Stripe", true), choice("adyen", "Adyen")],
  }),
  question({
    id: "q_repository",
    text: "Which repository should the work happen in?",
    reason: "More than one checkout repository is tracked here.",
    suggestedDefault: "D:/work/checkout-api",
  }),
  question({
    id: "q_notes",
    text: "Anything else the work should respect?",
    reason: "Optional context for the plan.",
    essential: false,
    choices: [choice("no_extra", "Nothing else")],
  }),
])

export default {
  title: "App/Session/Clarification",
  id: "app-session-clarification",
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The clarification dialog from an unanswered requirement request, rendered on the shared OpenBots dialog surface.",
      },
    },
  },
}

export const Default = {
  globals: { theme: "dark" },
  render: () => <Panel request={payment} />,
}

export const Light = {
  globals: { theme: "light" },
  render: () => <Panel request={payment} />,
}

/** Free-text defaults the project itself supplied, with no user input yet. */
export const Suggested = {
  globals: { theme: "dark" },
  render: () => (
    <Panel
      request={clarification({ version: 2 }, [
        question({
          id: "q_branch",
          text: "Which Git branch should the release target?",
          reason: "The release branch is not the branch this conversation started on.",
          suggestedDefault: "release/2.4",
          choices: [choice("release/2.4", "release/2.4", true), choice("release/2.3", "release/2.3")],
        }),
      ])}
    />
  ),
}

/** Enough questions that the body, not the page, scrolls. */
export const LongForm = {
  globals: { theme: "light" },
  render: () => (
    <Panel
      request={clarification(
        { version: 3 },
        Array.from({ length: 7 }, (_, index) =>
          question({
            id: `q_${index}`,
            text: `Configuration ${index + 1}`,
            reason: "Each of these changes how the work is carried out.",
          }),
        ),
      )}
    />
  ),
}
