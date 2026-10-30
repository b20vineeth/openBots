import { Instance } from "@openbots/core/instance/service"
import { LocationServiceMap } from "@openbots/core/location-services"
import { Session } from "@openbots/core/session"
import { LocationNotFoundError, InvalidRequestError, SessionNotFoundError } from "@openbots/protocol/errors"
import { Effect, Layer, Option } from "effect"
import { HttpRouter, HttpServerRequest } from "effect/http"
import { HttpApiMiddleware } from "effect/http-api"
import { ServerAuth } from "../auth"
import { locationErrors, requestRef, sessionInfo, type LocationServices } from "../location"
import { requestAuthorization } from "./authorization"

export class FormLocationMiddleware extends HttpApiMiddleware.Service<
  FormLocationMiddleware,
  { provides: LocationServices }
>()("@opencode/HttpApiFormLocation", {
  error: [InvalidRequestError, SessionNotFoundError, LocationNotFoundError],
}) {}

export const formLocationLayer = Layer.effect(
  FormLocationMiddleware,
  Effect.gen(function* () {
    const sessions = yield* Session.Service
    const instances = yield* Instance.Service
    const locations = yield* LocationServiceMap.Service
    const config = yield* ServerAuth.Config

    return FormLocationMiddleware.of((effect) =>
      Effect.gen(function* () {
        const route = yield* HttpRouter.RouteContext
        if (route.params.sessionID === "global") {
          // Temporary MCP elicitation escape hatch. This is still Location-scoped; it only bypasses
          // the session row lookup because some MCP elicitations cannot currently be attributed to
          // a real session. Keep this undocumented and remove once elicitations carry session ownership.
          const request = yield* HttpServerRequest.HttpServerRequest
          return yield* effect.pipe(Effect.provide(locations.get(requestRef(request))), locationErrors)
        }

        const session = yield* sessionInfo(sessions, route.params.sessionID)
        // Same scope rule as the session middleware, read from the request so it does not depend on which
        // middleware the endpoint declares. Refusal is the not-found answer, so existence is not disclosed.
        const request = yield* HttpServerRequest.HttpServerRequest
        const authorization = yield* requestAuthorization(request, config)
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
