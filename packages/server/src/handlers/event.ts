import { Event } from "@openbots/schema/event"
import { Effect, Option, Stream } from "effect"
import { HttpServerResponse } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { ServerAuth } from "../auth"
import { EventFeed } from "../event-feed"

export const EventHandler = HttpApiBuilder.group(Api, "server.event", (handlers) =>
  Effect.gen(function* () {
    const feed = yield* EventFeed.Service
    return handlers.handleRaw("event.subscribe", () =>
      Effect.gen(function* () {
        // The subscription carries the verified caller's visibility, decided here and never by the
        // stream's payloads. The owner and the open local server keep the unfiltered feed.
        const authorization = Option.getOrUndefined(yield* Effect.serviceOption(ServerAuth.RequestAuthorization))
        const readable = ServerAuth.readableProjects(authorization)
        const caller =
          readable === undefined
            ? undefined
            : {
                projects: readable,
                expiresAt:
                  authorization?.principal.kind === "paired-device" ? authorization.principal.expiresAt : undefined,
              }
        const connected = {
          id: Event.ID.create(),
          type: "server.connected",
          data: {},
        } as const
        const output = Stream.unwrap(
          feed.subscribe(caller).pipe(
            Effect.map((live) => Stream.make(EventFeed.frame(connected)).pipe(Stream.concat(live))),
          ),
        )
        const heartbeat = Stream.tick("15 seconds").pipe(Stream.map(() => ": heartbeat\n\n"))
        return HttpServerResponse.stream(
          output.pipe(Stream.merge(heartbeat, { haltStrategy: "left" }), Stream.encodeText),
          {
            contentType: "text/event-stream",
            headers: {
              "Cache-Control": "no-cache, no-transform",
              "X-Accel-Buffering": "no",
              "X-Content-Type-Options": "nosniff",
            },
          },
        )
      }),
    )
  }),
)
