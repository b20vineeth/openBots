import { FileSystem } from "@openbots/core/filesystem"
import { Location } from "@openbots/core/location"
import { Plugin } from "@openbots/core/plugin"
import { LocationServiceMap } from "@openbots/core/location-services"
import { ProjectV2 } from "@openbots/core/project-v2"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { LocationNotFoundError, InvalidRequestError, ServiceUnavailableError } from "@openbots/protocol/errors"
import { Effect, Layer, Option, Schema } from "effect"
import { HttpServerRequest } from "effect/http"
import { HttpApiMiddleware } from "effect/http-api"
import { ServerAuth } from "./auth"
import { header } from "./headers"
import { missingSession } from "./handlers/session-error"
import { requestAuthorization } from "./middleware/authorization"

export type LocationServices = Layer.Success<ReturnType<(typeof LocationServiceMap.Service)["get"]>>

export class LocationMiddleware extends HttpApiMiddleware.Service<LocationMiddleware, { provides: LocationServices }>()(
  "@openbots/HttpApiLocation",
  // A request carrying both a canonical and a legacy directory header with different values is a
  // bad request rather than an unknown location, so the callers can tell the two apart.
  { error: [LocationNotFoundError, InvalidRequestError] },
) {}

export function locationErrors<A, E, R>(effect: Effect.Effect<A, E, R>) {
  return effect.pipe(
    Effect.catchIf(
      (error): error is Extract<E, FileSystem.DirectoryNotFoundError> =>
        error instanceof FileSystem.DirectoryNotFoundError,
      (error) =>
        Effect.fail(
          new LocationNotFoundError({
            location: { directory: error.directory },
            message: `Location not found: ${error.directory}`,
          }),
        ),
    ),
  )
}

export const awaitPlugins = Plugin.awaitActivation.pipe(
  Effect.timeoutOrElse({
    duration: "5 seconds",
    orElse: () =>
      Effect.fail(
        new ServiceUnavailableError({
          message: "Location plugins did not finish activating",
          service: "plugin",
        }),
      ),
  }),
)

export function response<A, E, R>(data: Effect.Effect<A, E, R>) {
  return Effect.gen(function* () {
    const location = yield* Location.Service
    return {
      location: new Location.Info({
        directory: location.directory,
        project: location.project,
      }),
      data: yield* data,
    }
  })
}

const decodeSessionID = Schema.decodeUnknownEffect(Session.ID)

export const sessionInfo = Effect.fnUntraced(function* (sessions: Session.Interface, sessionID: unknown) {
  const id = yield* decodeSessionID(sessionID).pipe(
    Effect.mapError(() => new InvalidRequestError({ message: "Invalid session ID", field: "sessionID" })),
  )
  return yield* sessions.get(id).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
})

/** The directory this request names, or none when it asks for the server default. */
export function requestDirectory(request: HttpServerRequest.HttpServerRequest): AbsolutePath | undefined {
  const query = new URL(request.url, "http://localhost").searchParams
  // The legacy spelling an earlier client sent is accepted only here, through the compatibility
  // boundary, and a request carrying both spellings with different values is rejected.
  const named = header(request.headers, "x-openbots-directory")
  const directory = query.get("location[directory]") || (named === undefined ? undefined : decode(named))
  return directory === undefined ? undefined : AbsolutePath.make(directory)
}

export function requestRef(request: HttpServerRequest.HttpServerRequest): Location.Ref {
  return Location.Ref.make({
    directory: requestDirectory(request) ?? AbsolutePath.make(process.cwd()),
  })
}

function decode(input: string) {
  try {
    return decodeURIComponent(input)
  } catch {
    return input
  }
}

/**
 * Refuse a paired device a directory outside the folders of the project its credential names.
 *
 * Session requests already answer only from the placement stored on the session, but a location-scoped
 * request can name its own directory, so a named directory has to be authorized. The owner and the open
 * local server stay unrestricted, and a refusal answers exactly like an unknown directory so the
 * boundary cannot be enumerated. A request that names nothing keeps the server default it has always
 * had: routes that address their resource by ID (project metadata) legitimately omit a directory, and
 * requiring one there would break them without protecting anything.
 */
const requireProjectScope = Effect.fnUntraced(function* (
  request: HttpServerRequest.HttpServerRequest,
  directory: AbsolutePath,
  config: ServerAuth.Info,
  projects: ProjectV2.Interface,
) {
  const authorization = yield* requestAuthorization(request, config)
  const readable = ServerAuth.readableProjects(Option.getOrUndefined(authorization))
  if (readable === undefined) return
  const permitted = yield* Effect.forEach(readable, (projectID) =>
    projects.get(ProjectV2.ID.make(projectID)).pipe(Effect.option),
  )
  const allowed = yield* Effect.forEach(
    permitted.filter(Option.isSome),
    (project) =>
      ProjectV2.locationFor(project.value, directory).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      ),
  )
  if (allowed.some(Boolean)) return
  return yield* new LocationNotFoundError({ location: { directory }, message: `Location not found: ${directory}` })
})

export const layer = Layer.effect(
  LocationMiddleware,
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    const projects = yield* ProjectV2.Service
    const config = yield* ServerAuth.Config
    return LocationMiddleware.of((effect) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const directory = yield* Effect.try({
          try: () => requestDirectory(request),
          catch: () =>
            new InvalidRequestError({
              message: "Conflicting directory headers",
              field: "x-openbots-directory",
            }),
        })
        if (directory !== undefined) yield* requireProjectScope(request, directory, config, projects)
        return yield* effect.pipe(
          Effect.provide(locations.get(Location.Ref.make({ directory: directory ?? AbsolutePath.make(process.cwd()) }))),
          locationErrors,
        )
      }),
    )
  }),
)
