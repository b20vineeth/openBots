import { Instance } from "@openbots/core/instance/service"
import { Session } from "@openbots/core/session"
import { Context, Effect, Layer, Option } from "effect"
import { HttpRouter, HttpServerRequest } from "effect/http"
import { HttpApiMiddleware } from "effect/http-api"
import { LocationNotFoundError, InvalidRequestError, SessionNotFoundError } from "@openbots/protocol/errors"
import { ServerAuth } from "../auth"
import { locationErrors, sessionInfo, type LocationServices } from "../location"
import { requestAuthorization } from "./authorization"

/**
 * The session a route was authorized for.
 *
 * Resolved once by `SessionLocationMiddleware` so a route that also needs the session's instance graph
 * does not resolve and authorize the same session twice.
 */
export class SessionAccess extends Context.Service<SessionAccess, Session.Info>()("@openbots/SessionAccess") {}

/**
 * Resolves the session named by the route and compares the caller with the project that owns it.
 *
 * It provides no instance services: a route that only reads a session must not build that session's
 * location graph, because building it runs the location's configuration and plugin setup.
 */
export class SessionLocationMiddleware extends HttpApiMiddleware.Service<
  SessionLocationMiddleware,
  { provides: SessionAccess }
>()("@openbots/HttpApiSessionLocation", {
  error: [InvalidRequestError, SessionNotFoundError, LocationNotFoundError],
}) {}

/**
 * Provides the authorized session's instance services.
 *
 * A route that declares this middleware instead of `SessionLocationMiddleware` gets the same
 * authorization, so instance services cannot be reached without it.
 */
export class SessionInstanceMiddleware extends HttpApiMiddleware.Service<
  SessionInstanceMiddleware,
  { provides: LocationServices }
>()("@openbots/HttpApiSessionInstance", {
  error: [InvalidRequestError, SessionNotFoundError, LocationNotFoundError],
}) {}

type Sessions = Context.Service.Shape<typeof Session.Service>
type AuthConfig = Context.Service.Shape<typeof ServerAuth.Config>

const authorizedSession = (sessions: Sessions, config: AuthConfig) =>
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
    return session
  })

export const sessionLocationLayer = Layer.effect(
  SessionLocationMiddleware,
  Effect.gen(function* () {
    const sessions = yield* Session.Service
    const instances = yield* Instance.Service
    const config = yield* ServerAuth.Config

    return SessionLocationMiddleware.of((effect) =>
      authorizedSession(sessions, config).pipe(
        Effect.flatMap((session) =>
          effect.pipe(
            Effect.provideService(SessionAccess, session),
            Effect.provideService(Instance.Service, instances),
            locationErrors,
          ),
        ),
      ),
    )
  }),
)

export const sessionInstanceLayer = Layer.effect(
  SessionInstanceMiddleware,
  Effect.gen(function* () {
    const instances = yield* Instance.Service
    const sessions = yield* Session.Service
    const config = yield* ServerAuth.Config

    return SessionInstanceMiddleware.of((effect) =>
      // Reuse the access middleware's resolution when a route declares both.
      Effect.serviceOption(SessionAccess).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => authorizedSession(sessions, config),
            onSome: (session) => Effect.succeed(session),
          }),
        ),
        Effect.flatMap((session) => effect.pipe(instances.provide(session), locationErrors)),
      ),
    )
  }),
)
