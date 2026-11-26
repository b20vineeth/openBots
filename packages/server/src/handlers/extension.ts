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

/** Why an unkeyed server refuses, and how a development server deliberately allows it. */
const unconfigured = () =>
  `This server has no approval authority configured (${ApprovalAuthority.ENV}), so an extension change must be approved from the OpenBots desktop app. A development server can accept unsigned approvals with ${ApprovalAuthority.UNSIGNED_ENV}=1.`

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
        const mode = ApprovalAuthority.mode()
        // A sidecar that lost its key refuses instead of accepting its caller's own answer; only a
        // development server that opted in decides unsigned.
        if (mode === "disabled") return yield* deny(unconfigured())
        // The answer is a signature by the protected surface over this record and this fingerprint,
        // so an answer for another operation, an older one, or a client-supplied assertion is refused.
        const refused =
          mode === "signed"
            ? ApprovalAuthority.verify({
                approvalID: id,
                decision: ctx.payload.decision,
                fingerprint: current.fingerprint,
                proof: ctx.payload.proof,
              })
            : undefined
        if (refused) return yield* deny(refused.reason)
        const decided = yield* attempt(
          approvals.decide({
            id,
            by:
              mode === "signed"
                ? (ApprovalAuthority.signer() ?? "human:unknown")
                : ApprovalAuthority.unverified(caller.actor),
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
