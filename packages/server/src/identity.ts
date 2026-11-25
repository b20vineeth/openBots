import { Location } from "@openbots/core/location"
import { ForbiddenError } from "@openbots/protocol/errors"
import { Effect, Option } from "effect"
import { ServerAuth } from "./auth"

/**
 * Who a privileged operation is attributed to. The value comes from the credential the authorization
 * middleware verified, never from a header, a body field or a plugin; an open local server has one
 * install-wide owner, which is the same identity that may act without a password there.
 */
export const actor = Effect.fnUntraced(function* () {
  const authorization = Option.getOrUndefined(yield* Effect.serviceOption(ServerAuth.RequestAuthorization))
  if (!authorization) return "owner:local"
  if (authorization.principal.kind === "local-owner") return `owner:${authorization.principal.credentialId}`
  return `device:${authorization.principal.credentialId}`
})

/**
 * Whether this caller may answer an approval at all. A paired device and any automation credential
 * are requesting capabilities only: answering is the owner's, and the proof that accompanies the
 * answer is what proves a person made it. This is the second gate, not the only one.
 */
export const approving = Effect.fnUntraced(function* () {
  const authorization = Option.getOrUndefined(yield* Effect.serviceOption(ServerAuth.RequestAuthorization))
  if (authorization && authorization.principal.kind !== "local-owner")
    return yield* new ForbiddenError({
      message:
        "An extension approval must be answered by the owner from the protected approval surface, not by a device or automation credential.",
    })
})

/**
 * The project an extension operation runs in, after the caller's scope is checked. A paired device
 * may only act on the project its claim names, so an approval issued in one project cannot be spent
 * from another device scope, and an operation on a project the caller cannot see is refused here.
 */
export const acting = Effect.fnUntraced(function* () {
  const authorization = Option.getOrUndefined(yield* Effect.serviceOption(ServerAuth.RequestAuthorization))
  const location = yield* Location.Service
  const projectID = location.project.id
  if (!ServerAuth.allowsProject(authorization, projectID))
    return yield* new ForbiddenError({ message: "This caller may not act on this project." })
  return { actor: yield* actor(), projectID, directory: location.directory }
})
