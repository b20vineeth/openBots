import { ExtensionApproval } from "@openbots/core/extension-repository/approval"
import { ConflictError, ForbiddenError, InvalidRequestError } from "@openbots/protocol/errors"
import { Effect, Option, Schema } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { acting } from "../identity"
import { response } from "../location"

const decodeID = Schema.decodeUnknownOption(ExtensionApproval.ID)

const attempt = <A>(effect: Effect.Effect<A, ExtensionApproval.Failure>): Effect.Effect<A, InvalidRequestError | ConflictError | ForbiddenError> =>
  effect.pipe(
    Effect.mapError((error) => {
      switch (error.code) {
        case "FORBIDDEN":
          return new ForbiddenError({ message: error.message })
        case "NOT_FOUND":
          return new InvalidRequestError({ message: error.message, field: "approvalID", kind: "NOT_FOUND" })
        case "NOT_APPROVED":
        case "EXPIRED":
        case "CONSUMED":
        case "CHANGED":
        case "PROJECT_MISMATCH":
          return new ConflictError({ message: error.message, resource: "extension-approval" })
        default:
          return new ForbiddenError({ message: error.message })
      }
    }),
  )

const approvalID = (value: string) => {
  const decoded = decodeID(value)
  return Option.isSome(decoded) ? decoded.value : undefined
}

export const ExtensionHandler = HttpApiBuilder.group(Api, "server.extension", (handlers) =>
  handlers
    .handle(
      "extension.approval.list",
      Effect.fn(function* () {
        yield* acting()
        const approvals = yield* ExtensionApproval.Service
        return yield* response(approvals.list({ limit: 100 }))
      }),
    )
    .handle(
      "extension.approval.decide",
      Effect.fn(function* (ctx) {
        const caller = yield* acting()
        const id = approvalID(ctx.params.approvalID)
        if (id === undefined)
          return yield* new InvalidRequestError({ message: "That approval id is not valid.", field: "approvalID" })
        const approvals = yield* ExtensionApproval.Service
        const decided = yield* attempt(
          approvals.decide({
            id,
            by: caller.actor,
            decision: ctx.payload.decision,
            ...(ctx.payload.reason === undefined ? {} : { reason: ctx.payload.reason }),
          }),
        )
        return yield* response(Effect.succeed(decided))
      }),
    )
    .handle(
      "extension.approval.cancel",
      Effect.fn(function* (ctx) {
        const caller = yield* acting()
        const id = approvalID(ctx.params.approvalID)
        if (id === undefined)
          return yield* new InvalidRequestError({ message: "That approval id is not valid.", field: "approvalID" })
        const approvals = yield* ExtensionApproval.Service
        const cancelled = yield* attempt(approvals.cancel({ id, by: caller.actor }))
        return yield* response(Effect.succeed(cancelled))
      }),
    )
    .handle(
      "extension.audit",
      Effect.fn(function* () {
        yield* acting()
        const approvals = yield* ExtensionApproval.Service
        return yield* response(approvals.events(100))
      }),
    ),
)
