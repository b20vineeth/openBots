import { ExtensionApproval } from "@openbots/core/extension-repository/approval"
import { ConflictError, ForbiddenError, InvalidRequestError } from "@openbots/protocol/errors"
import { Effect, Option, Schema } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { ApprovalAuthority } from "../approval-authority"
import { acting, approving } from "../identity"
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
        // A device or automation credential may request an approval but never answer one.
        yield* approving()
        const id = approvalID(ctx.params.approvalID)
        if (id === undefined)
          return yield* new InvalidRequestError({ message: "That approval id is not valid.", field: "approvalID" })
        const approvals = yield* ExtensionApproval.Service
        const current = yield* approvals.get(id)
        if (!current)
          return yield* new InvalidRequestError({
            message: "This approval no longer exists.",
            field: "approvalID",
            kind: "NOT_FOUND",
          })
        // Every refusal is durable evidence: the same entry records why, for whom and on what.
        const deny = (reason: string) =>
          approvals
            .audit({
              event: "access.denied",
              actor: caller.actor,
              outcome: "denied",
              operation: current.request.operation,
              kind: current.request.kind,
              target: current.request.target,
              projectID: caller.projectID,
              detail: reason,
            })
            .pipe(Effect.andThen(Effect.fail(new ForbiddenError({ message: reason }))))
        // A server that lost its authority refuses instead of accepting its caller's own answer.
        if (ApprovalAuthority.mode() === "disabled") return yield* deny(ApprovalAuthority.disabledReason())
        // A client that cannot show the protected confirmation has no proof: ask the local approval
        // surface for one. The surface holds the key, so this process can only request an answer.
        const answer: ApprovalAuthority.Proof | ApprovalAuthority.Failure =
          ctx.payload.proof ??
          (yield* Effect.promise(() =>
            ApprovalAuthority.reach({
              approvalID: id,
              decision: ctx.payload.decision,
              fingerprint: current.fingerprint,
              target: current.request.target,
            }),
          ))
        if ("reason" in answer) {
          // A dismissed confirmation withdraws the record, so no approval is left pending.
          if (answer.cancelled) yield* Effect.ignore(approvals.cancel({ id, by: caller.actor }))
          return yield* deny(answer.reason)
        }
        // The answer is a signature over this record and this fingerprint, so an answer for another
        // operation, an older one, or a client-supplied assertion is refused.
        const refused = ApprovalAuthority.verify({
          approvalID: id,
          decision: ctx.payload.decision,
          fingerprint: current.fingerprint,
          proof: answer,
        })
        if (refused) return yield* deny(refused.reason)
        const decided = yield* attempt(
          approvals.decide({
            id,
            by:
              ApprovalAuthority.signer() ?? "human:unknown",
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
