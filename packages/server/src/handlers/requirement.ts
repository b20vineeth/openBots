import { RequirementGate } from "@openbots/core/requirement-gate"
import { RequirementState } from "@openbots/core/requirement-state"
import { Session } from "@openbots/core/session"
import { InvalidRequestError } from "@openbots/protocol/errors"
import { Requirement } from "@openbots/schema/requirement"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { response, sessionInfo } from "../location"

/**
 * Reads and records clarification for one conversation.
 *
 * The handler never re-derives readiness: `RequirementGate` evaluates the stored specification, so
 * an answer submitted here cannot admit a request the gate still considers unresolved. The session
 * in the URL is checked against the specification's own session, which is what keeps one
 * conversation — or project — from answering another's question.
 */
const unavailable = () =>
  new InvalidRequestError({ message: "Requirement analysis is not active for this server", field: "requirement" })

export const RequirementHandler = HttpApiBuilder.group(Api, "requirement", (handlers) =>
  handlers
    .handle(
      "requirement.get",
      Effect.fn(function* (ctx) {
        const sessions = yield* Session.Service
        const info = yield* sessionInfo(sessions, ctx.params.sessionID)
        const store = RequirementState.current()
        const spec = store?.forSession(info.id)
        return yield* response(Effect.succeed(spec === undefined ? null : RequirementGate.view(spec)))
      }),
    )
    .handle(
      "requirement.answer",
      Effect.fn(function* (ctx) {
        const sessions = yield* Session.Service
        const info = yield* sessionInfo(sessions, ctx.params.sessionID)
        const store = RequirementState.current()
        if (store === undefined) return yield* Effect.fail(unavailable())

        const document = store.document()
        const specID = Requirement.ID.make(ctx.payload.specID)
        const spec = document.specs.find((item) => item.id === specID)
        if (spec === undefined)
          return yield* Effect.fail(
            new InvalidRequestError({ message: `No requirement with id ${ctx.payload.specID}`, field: "specID" }),
          )

        const answered = RequirementGate.respond(document, {
          specID,
          sessionID: info.id,
          ...(spec.projectID === undefined ? {} : { projectID: spec.projectID }),
          expectedVersion: ctx.payload.expectedVersion,
          answers: ctx.payload.answers.map((answer) => ({ ...answer, answeredAt: Date.now() })),
        })
        if (!answered.ok)
          return yield* Effect.fail(new InvalidRequestError({ message: answered.message, field: answered.field }))

        yield* store.save(answered.value.document)
        // The original prompt is already admitted; answering only removes the gate. Only a
        // multi-part request needs a continuation through the planner: one requirement has no
        // automatic To-Do to schedule, and starting a resumed turn there can hold the answer
        // request behind the still-active initial turn. The detached fiber keeps this response
        // immediate.
        if (answered.value.view.executable && answered.value.view.functional.length > 1)
          yield* Effect.forkDetach(
            sessions
              .synthetic({
                sessionID: info.id,
                text: answered.value.view.request,
                description: "Resume the request after its clarification was answered",
                resume: true,
              })
              .pipe(Effect.ignore),
          )
        return yield* response(Effect.succeed(answered.value.view))
      }),
    )
    .handle(
      "requirement.cancel",
      Effect.fn(function* (ctx) {
        const sessions = yield* Session.Service
        const info = yield* sessionInfo(sessions, ctx.params.sessionID)
        const store = RequirementState.current()
        if (store === undefined) return yield* Effect.fail(unavailable())

        const document = store.document()
        const specID = Requirement.ID.make(ctx.payload.specID)
        const spec = document.specs.find((item) => item.id === specID)
        if (spec === undefined)
          return yield* Effect.fail(
            new InvalidRequestError({ message: `No requirement with id ${ctx.payload.specID}`, field: "specID" }),
          )

        const cancelled = RequirementGate.cancel(document, {
          specID,
          sessionID: info.id,
          ...(spec.projectID === undefined ? {} : { projectID: spec.projectID }),
        })
        if (!cancelled.ok)
          return yield* Effect.fail(new InvalidRequestError({ message: cancelled.message, field: cancelled.field }))

        yield* store.save(cancelled.value.document)
        return yield* response(Effect.succeed(cancelled.value.view))
      }),
    ),
)
