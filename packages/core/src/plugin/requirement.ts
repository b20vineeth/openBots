export * as RequirementPlugin from "./requirement.js"

import { Message } from "@openbots/ai"
import { define } from "@openbots/plugin/effect/plugin"
import type { SessionDomain } from "@openbots/plugin/effect/session"
import type { Spec } from "@openbots/schema/requirement"
import type { SessionID } from "@openbots/schema/session-id"
import { Tool } from "@openbots/schema/tool"
import { Global } from "@openbots/util/global"
import { Effect, Result } from "effect"
import { mkdir } from "node:fs/promises"
import path from "path"
import { Requirement } from "../requirement.js"
import { RequirementAnalysis } from "../requirement-analysis.js"
import { RequirementGate } from "../requirement-gate.js"
import { RequirementState } from "../requirement-state.js"
import { Session } from "../session.js"
import { internal } from "./internal-message.js"

/**
 * Connects requirement analysis to the real chat request path.
 *
 * Every top-level request is analysed once. A request whose decisions are unresolved stops two
 * things: the planner does not decompose it into tasks, and mutating tools refuse to run. Read-only
 * work stays available so the agent can ground its questions, and conversation is never gated —
 * a message that asks for no work is admitted exactly as before.
 *
 * The model is never asked whether the request is ready. Readiness comes from the stored
 * specification through `RequirementGate`, so a model that answers "ready" cannot start work.
 */

/** Tools that could change the workspace, run a command, or start more work. */
const mutating = new Set([
  "edit",
  "write",
  "patch",
  "multiedit",
  "apply_patch",
  "shell",
  "bash",
  "todo",
  "todowrite",
  "subagent",
  "task",
  "playwright",
  "spreadsheet",
])

const changes = (tool: string) => mutating.has(tool) || tool.startsWith("git") || tool.startsWith("vcs")

export const Plugin = define({
  id: "tool.requirement",
  effect: Effect.fn("RequirementPlugin.Plugin")(function* (ctx) {
    const global = yield* Global.Service
    const sessions = yield* Session.Service
    // Requirements live beside the application's other durable local state, never in the user's
    // project, so analysing a request cannot write into the repository being discussed.
    const directory = path.join(global.home, ".openbots", "requirements")
    const store = yield* Effect.promise(async () => {
      await mkdir(directory, { recursive: true })
      return Requirement.open(directory)
    })
    const state = RequirementState.publish(RequirementState.create({ document: store.read, write: store.write }))

    yield* ctx.session.hook("context", (event) =>
      Effect.gen(function* () {
        const request = latestRequest(event.messages)
        if (request === undefined) return

        // A child works one task the parent already delegated; analysing its prompt would open a
        // requirement gate in a session the user does not talk to, and the parent's own request is
        // the one that carries the decisions.
        const session = yield* sessions.get(event.sessionID).pipe(Effect.orElseSucceed(() => undefined))
        if (session?.parentID !== undefined) return

        const existing = state.forSession(event.sessionID)
        // A request that was already analysed is never re-analysed, so a later step or a UI update
        // cannot ask the same question again or forget an answer already recorded.
        if (existing !== undefined && existing.originalRequest === request && !cancelled(existing)) {
          if (!RequirementGate.gate(existing).allowed) yield* withhold(ctx.session, event, existing)
          else resolve(event, existing)
          return
        }

        const analysis = yield* RequirementAnalysis.analyze({
          request,
          call: (prompt) => ctx.generate.text({ prompt }).pipe(Effect.map((output) => output.text)),
        })
        if (Result.isFailure(analysis)) {
          yield* Effect.logWarning("requirement analysis could not run", {
            sessionID: event.sessionID,
            reason: analysis.failure.reason,
          })
          return
        }
        // Conversation asks for no work; it keeps the behaviour it had before this gate existed.
        if (analysis.success.source === "informational") return

        const started = RequirementGate.start(state.document(), {
          request,
          sessionID: event.sessionID,
          output: analysis.success.output,
        })
        if (!started.ok) {
          yield* Effect.logWarning("requirement specification was refused", {
            sessionID: event.sessionID,
            message: started.message,
          })
          return
        }
        // A persistence failure leaves the in-memory gate in force for this process rather than
        // letting an unrecorded specification silently disappear.
        yield* state
          .save(started.value.document)
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("failed to persist requirement specification", { sessionID: event.sessionID, cause }),
            ),
          )
        if (analysis.success.source === "fallback")
          yield* Effect.logInfo("requirement analysis fell back to the request text", {
            sessionID: event.sessionID,
            discarded: analysis.success.discarded,
          })
        if (!started.value.view.executable) yield* withhold(ctx.session, event, started.value.spec)
      }),
    )

    // The second half of the gate: while a request is unresolved, no tool that could act on it runs.
    // Refusing here is what makes the gate enforceable rather than advisory.
    yield* ctx.tool.hook("execute.before", (event) =>
      Effect.gen(function* () {
        if (!changes(event.tool)) return
        const spec = state.forSession(event.sessionID)
        if (spec === undefined) return
        const decision = RequirementGate.gate(spec)
        if (decision.allowed) return
        return yield* Effect.fail(
          new Tool.Error({
            message: [
              "This request has unresolved requirements, so work cannot start yet.",
              decision.message ?? "",
              "Read-only tools are available. Do not implement, run commands or delegate; tell the user which decision is needed.",
            ]
              .filter((line) => line.length > 0)
              .join(" "),
            metadata: { requirement: spec.id, readiness: decision.readiness },
          }),
        )
      }),
    )
  }),
})

/** Tells the model what is unresolved, and records the same reminder in the transcript. */
function withhold(
  session: Pick<SessionDomain, "synthetic">,
  event: { readonly sessionID: SessionID; messages: Array<Message> },
  spec: Spec,
) {
  const decision = RequirementGate.gate(spec)
  const view = RequirementGate.view(spec)
  const text = [
    `<requirement-gate spec="${spec.id}" version="${view.version}" readiness="${decision.readiness}">`,
    `Request: ${spec.originalRequest}`,
    decision.message ?? "Requirements are not resolved yet.",
    ...view.questions
      .filter((question) => question.essential && !view.decisions.some((item) => item.questionID === question.id))
      .map((question) => `- ${question.text} Reason: ${question.reason}`),
    "Do not implement this request, run commands, or start a task plan. Read-only investigation is allowed so the questions can be grounded. The clarification panel records the user's answers.",
    "</requirement-gate>",
  ].join("\n")

  if (event.messages.some((message) => message.content.some((part) => part.type === "text" && part.text === text)))
    return Effect.void
  const at = event.messages.at(-1)?.role === "user" ? event.messages.length - 1 : event.messages.length
  event.messages.splice(at, 0, Message.user(text))
  return session
    .synthetic({ sessionID: event.sessionID, text, resume: false })
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("failed to persist requirement gate reminder", { sessionID: event.sessionID, cause }),
      ),
    )
}

/**
 * Replaces the stale "do not implement" reminder once the user has resolved the gate.
 *
 * The reminder is durable, so it is still in the loaded history on the resumed step. Rewriting it
 * in the model's context carries the recorded decisions forward without admitting another prompt
 * and without pretending the answers are permissions.
 */
function resolve(event: { readonly messages: Array<Message> }, spec: Spec) {
  const view = RequirementGate.view(spec)
  const questions = new Map(Requirement.current(spec).openQuestions.map((question) => [question.id, question.text]))
  const answers = view.decisions.map(
    (decision) => `- ${questions.get(decision.questionID) ?? decision.questionID}: ${decision.answer}`,
  )
  const text = [
    `<requirement-gate spec="${spec.id}" version="${view.version}" readiness="${view.readiness}" resolved="true">`,
    `Request: ${spec.originalRequest}`,
    answers.length > 0 ? `The user answered:\n${answers.join("\n")}` : "The user resolved the requirement questions.",
    "Proceed with the original request. The answers are decisions, not permissions; the execution boundary still applies.",
    "</requirement-gate>",
  ].join("\n")

  for (const [index, message] of event.messages.entries()) {
    if (message.role !== "user") continue
    if (!message.content.some((part) => part.type === "text" && part.text.startsWith(`<requirement-gate spec="${spec.id}"`)))
      continue
    event.messages[index] = Message.user(text)
  }
}

function cancelled(spec: Spec) {
  return Requirement.current(spec).state === "cancelled"
}

/** The newest thing the user asked for, ignoring reminders, plans and delegated prompts. */
function latestRequest(messages: ReadonlyArray<Message>): string | undefined {
  const message = messages.findLast((message) => message.role === "user")
  if (message === undefined) return undefined
  const text = message.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .trim()
  if (text.length === 0) return undefined
  // A subagent completion notice is an internal event, not a request: analysing it would spend a
  // provider call to classify a message the user never wrote and could record a requirement nobody
  // can answer.
  if (internal(text)) return undefined
  return text
}
