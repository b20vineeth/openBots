export * as EventFeed from "./event-feed"

import { Bus } from "@openbots/core/bus"
import { SessionStore } from "@openbots/core/session/store"
import { Event } from "@openbots/schema/event"
import { Session } from "@openbots/schema/session"
import { isOpenCodeEvent, type OpenCodeEvent } from "@openbots/protocol/groups/event"
import { Cause, Context, Effect, Layer, Queue, Schema, Scope, Stream } from "effect"

export const SubscriberCapacity = 4_096

export class SubscriberOverflowError extends Schema.TaggedError<SubscriberOverflowError>()(
  "EventFeed.SubscriberOverflow",
  { capacity: Schema.Int },
) {}

export class EncodingError extends Schema.TaggedError<EncodingError>()("EventFeed.EncodingError", {
  eventID: Event.ID,
  eventType: Schema.String,
  cause: Schema.Defect(),
}) {}

/** A scoped credential's own expiry ended its subscription; the client must authenticate again. */
export class SubscriberExpiredError extends Schema.TaggedError<SubscriberExpiredError>()(
  "EventFeed.SubscriberExpired",
  {},
) {}

export type Error = SubscriberOverflowError | EncodingError | SubscriberExpiredError

/**
 * What the connected caller may see. `projects` absent means every project — the local owner and the
 * server with no password. A scoped caller is limited to the projects its credential names, and
 * `expiresAt` is that credential's own expiry so a stream cannot outlive it.
 */
export type Caller = {
  readonly projects?: ReadonlySet<string>
  readonly expiresAt?: number
}

export interface Interface {
  readonly subscribe: (caller?: Caller) => Effect.Effect<Stream.Stream<string, Error>, never, Scope.Scope>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/server/EventFeed") {}

export function frame(event: OpenCodeEvent) {
  return `data: ${JSON.stringify(event)}\n\n`
}

type Subscription = {
  readonly queue: Queue.Queue<string, Error>
  readonly caller: Caller
}

export const make = Effect.fn("EventFeed.make")(function* (
  observe: (subscriber: Bus.Subscriber) => Effect.Effect<Bus.Unsubscribe>,
  options?: {
    readonly capacity?: number
    readonly encode?: (event: OpenCodeEvent) => string
    /** The event's authoritative project, or `undefined` when the event cannot be attributed. */
    readonly projectOf?: (event: OpenCodeEvent) => Effect.Effect<string | undefined>
  },
) {
  const capacity = options?.capacity ?? SubscriberCapacity
  const render = options?.encode ?? frame
  const subscribers = new Set<Subscription>()

  const fail = (error: Error) =>
    Effect.sync(() => {
      const current = Array.from(subscribers)
      subscribers.clear()
      for (const subscriber of current) Queue.failCauseUnsafe(subscriber.queue, Cause.fail(error))
    })

  const publish = Effect.fnUntraced(function* (event: Event.Payload) {
    if (!isOpenCodeEvent(event)) return
    if (subscribers.size === 0) return
    // Ownership costs a store lookup, so it is resolved at most once per event and only while a
    // scoped subscriber is connected: the owner and the open local server never pay for it. An
    // event whose project cannot be resolved is withheld from scoped subscribers, never guessed.
    const scoped = Array.from(subscribers).some((subscriber) => subscriber.caller.projects !== undefined)
    const projectID = scoped ? yield* (options?.projectOf?.(event) ?? Effect.succeed(undefined)) : undefined
    const encoded = yield* Effect.try({
      try: () => render(event),
      catch: (cause) => new EncodingError({ eventID: event.id, eventType: event.type, cause }),
    }).pipe(
      Effect.catch((error) =>
        Effect.logError("Failed to encode public event", {
          eventID: error.eventID,
          eventType: error.eventType,
          cause: error.cause,
        }).pipe(Effect.andThen(fail(error)), Effect.as(undefined)),
      ),
    )
    if (encoded === undefined) return
    const now = Date.now()
    for (const subscriber of Array.from(subscribers)) {
      const allowed = subscriber.caller.projects
      // A scoped credential that has since expired keeps no stream: the subscription fails and the
      // client's reconnect is authenticated again.
      if (subscriber.caller.expiresAt !== undefined && subscriber.caller.expiresAt <= now) {
        subscribers.delete(subscriber)
        Queue.failCauseUnsafe(subscriber.queue, Cause.fail(new SubscriberExpiredError()))
        continue
      }
      // Filtered events are dropped silently: a placeholder would itself reveal that a foreign event
      // happened, which is the disclosure this filter exists to prevent. They also consume no
      // capacity, so foreign traffic cannot overflow an authorized subscriber.
      if (allowed !== undefined && (projectID === undefined || !allowed.has(projectID))) continue
      if (Queue.offerUnsafe(subscriber.queue, encoded)) continue
      subscribers.delete(subscriber)
      Queue.failCauseUnsafe(subscriber.queue, Cause.fail(new SubscriberOverflowError({ capacity })))
    }
  })

  const unsubscribe = yield* observe(publish)
  yield* Effect.addFinalizer(() => unsubscribe)

  return Service.of({
    subscribe: (caller = {}) =>
      Effect.acquireRelease(
        Queue.dropping<string, Error>(capacity).pipe(
          Effect.tap((queue) => Effect.sync(() => subscribers.add({ queue, caller }))),
        ),
        (queue) =>
          Effect.sync(() => {
            for (const subscriber of subscribers) if (subscriber.queue === queue) subscribers.delete(subscriber)
          }).pipe(Effect.andThen(Queue.shutdown(queue)), Effect.asVoid),
      ).pipe(Effect.map(Stream.fromQueue)),
  })
})

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const store = yield* SessionStore.Service
    return yield* make(bus.listen, { projectOf: projectOf(store) })
  }),
)

/**
 * The project an event belongs to, read from the session row it names rather than from the payload,
 * so an event cannot carry its own scope. An event that names no session, or names one the store does
 * not know, is unattributable: it is not delivered to a scoped caller.
 */
function projectOf(store: SessionStore.Interface) {
  return (event: OpenCodeEvent): Effect.Effect<string | undefined> => {
    const sessionID = sessionIDOf(event)
    if (sessionID === undefined) return Effect.succeed(undefined)
    return store.get(Session.ID.make(sessionID)).pipe(Effect.map((info) => info?.projectV2ID))
  }
}

function sessionIDOf(event: OpenCodeEvent) {
  const data: unknown = event.data
  if (typeof data !== "object" || data === null || !("sessionID" in data)) return
  return typeof data.sessionID === "string" ? data.sessionID : undefined
}
