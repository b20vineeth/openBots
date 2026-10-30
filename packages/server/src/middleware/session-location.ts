import { Instance } from "@openbots/core/instance/service"
import { Session } from "@openbots/core/session"
import { Effect, Layer, Option } from "effect"
import { HttpRouter, HttpServerRequest } from "effect/http"
import { HttpApiMiddleware } from "effect/http-api"
import { LocationNotFoundError, InvalidRequestError, SessionNotFoundError } from "@openbots/protocol/errors"
import { ServerAuth } from "../auth"
import { locationErrors, sessionInfo, type LocationServices } from "../location"
import { requestAuthorization } from "./authorization"

export class SessionLocationMiddleware extends HttpApiMiddleware.Service<
  SessionLocationMiddleware,
  { provides: LocationServices }
>()("@opencode/HttpApiSessionLocation", {
  error: [InvalidRequestError, SessionNotFoundError, LocationNotFoundError],
}) {}

export const sessionLocationLayer = Layer.effect(
  SessionLocationMiddleware,
  Effect.gen(function* () {
    const sessions = yield* Session.Service
    const instances = yield* Instance.Service
    const config = yield* ServerAuth.Config

    return SessionLocationMiddleware.of((effect) =>
      Effect.gen(function* () {
        const route = yield* HttpRouter.RouteContext
        const session = yield* sessionInfo(sessions, route.params.sessionID)
        // Read from the request rather than from the authorization middleware's service: this middleware
        // can run inside it, so the service is not always in scope, and a scope check that silently found
        // nothing would let every session through. Verification is the same function that gate uses.
        const request = yield* HttpServerRequest.HttpServerRequest
        const authorization = yield* requestAuthorization(request, config)
        // Every session-scoped route runs through here, so this is the one place a caller is compared
        // with the project that owns the session. Refusing with the same not-found error an unknown ID
        // produces keeps the response from confirming that some other project's session exists.
        if (!ServerAuth.allowsProject(Option.getOrUndefined(authorization), session.projectV2ID))
          return yield* new SessionNotFoundError({
            sessionID: session.id,
            message: `Session not found: ${session.id}`,
          })
        return yield* effect.pipe(instances.provide(session), locationErrors)
      }),
    )
  }),
)
