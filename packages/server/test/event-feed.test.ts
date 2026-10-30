import { describe, expect, test } from "bun:test"
import { Agent } from "@openbots/core/agent"
import { Bus } from "@openbots/core/bus"
import { Credential } from "@openbots/schema/credential"
import { Event } from "@openbots/schema/event"
import { IntegrationID } from "@openbots/schema/integration-id"
import { Deferred, Effect, Exit, Fiber, Option, Schema, Stream } from "effect"
import { it } from "../../core/test/lib/effect"
import { EventFeed } from "../src/event-feed"

const Internal = Bus.ephemeral({ type: "test.internal", schema: { value: Schema.String } })

const event = (id: string): Event.Payload<typeof Agent.Event.Updated> => ({
  id: Event.ID.make(`evt_${id}`),
  created: Date.now(),
  type: Agent.Event.Updated.type,
  data: {},
})

const status = (sessionID: string): Event.Payload => ({
  id: Event.ID.create(),
  created: Date.now(),
  type: "session.status",
  data: { sessionID, status: { type: "busy" } },
})

const internal = (value: string): Event.Payload<typeof Internal> => ({
  id: Event.ID.create(),
  created: Date.now(),
  type: Internal.type,
  data: { value },
})

function makeSource() {
  let subscriber: Bus.Subscriber | undefined
  return {
    observe: (next: Bus.Subscriber) =>
      Effect.sync(() => {
        subscriber = next
        return Effect.sync(() => {
          if (subscriber === next) subscriber = undefined
        })
      }),
    publish: (event: Event.Payload) => Effect.suspend(() => (subscriber ? subscriber(event) : Effect.void)),
  }
}

describe("EventFeed", () => {
  test("preserves the public SSE frame encoding", () => {
    const payload = event("wire")
    expect(EventFeed.frame(payload)).toBe(`data: ${JSON.stringify(payload)}\n\n`)
  })

  it.effect("encodes once and delivers the same frame to every subscriber", () =>
    Effect.gen(function* () {
      let encodes = 0
      const source = makeSource()
      const feed = yield* EventFeed.make(source.observe, {
        encode: (event) => {
          encodes += 1
          return event.type
        },
      })
      const first = yield* feed.subscribe()
      const second = yield* feed.subscribe()
      const left = yield* first.pipe(Stream.take(1), Stream.runCollect, Effect.forkScoped)
      const right = yield* second.pipe(Stream.take(1), Stream.runCollect, Effect.forkScoped)

      yield* source.publish(event("example"))

      expect([Array.from(yield* Fiber.join(left)), Array.from(yield* Fiber.join(right))]).toEqual([
        [Agent.Event.Updated.type],
        [Agent.Event.Updated.type],
      ])
      expect(encodes).toBe(1)
    }),
  )

  it.effect("fails only the subscriber that exceeds its lag capacity", () =>
    Effect.gen(function* () {
      const source = makeSource()
      const feed = yield* EventFeed.make(source.observe, {
        capacity: 1,
        encode: (event) => event.id,
      })
      const slow = yield* feed.subscribe()
      const fast = yield* feed.subscribe()
      const first = yield* Deferred.make<void>()
      const second = yield* Deferred.make<void>()
      const received = new Array<string>()
      const fastFiber = yield* fast.pipe(
        Stream.take(3),
        Stream.runForEach((frame) =>
          Effect.sync(() => received.push(frame)).pipe(
            Effect.andThen(
              frame === "evt_one"
                ? Deferred.succeed(first, undefined)
                : frame === "evt_two"
                  ? Deferred.succeed(second, undefined)
                  : Effect.void,
            ),
          ),
        ),
        Effect.forkScoped,
      )

      yield* source.publish(event("one"))
      yield* Deferred.await(first)
      yield* source.publish(event("two"))
      yield* Deferred.await(second)
      yield* source.publish(event("three"))

      yield* Fiber.join(fastFiber)

      const result = yield* slow.pipe(Stream.runCollect, Effect.exit)
      expect(received).toEqual(["evt_one", "evt_two", "evt_three"])
      expect(Exit.isFailure(result)).toBeTrue()
      if (Exit.isSuccess(result)) return
      expect(Option.getOrUndefined(Exit.findErrorOption(result))).toBeInstanceOf(EventFeed.SubscriberOverflowError)
    }),
  )

  it.effect("delivers global credential events to public subscribers", () =>
    Effect.gen(function* () {
      const source = makeSource()
      const feed = yield* EventFeed.make(source.observe, { encode: (event) => event.type })
      const stream = yield* feed.subscribe()
      const received = yield* stream.pipe(Stream.take(1), Stream.runCollect, Effect.forkScoped)

      yield* source.publish({
        id: Event.ID.create(),
        created: Date.now(),
        type: Credential.Event.Switched.type,
        data: {
          credentialID: Credential.ID.make("cred_test"),
          integrationID: IntegrationID.make("openai"),
        },
      })

      expect(Array.from(yield* Fiber.join(received))).toEqual([Credential.Event.Switched.type])
    }),
  )

  it.effect("filters internal events before they consume subscriber capacity", () =>
    Effect.gen(function* () {
      const source = makeSource()
      const feed = yield* EventFeed.make(source.observe, { capacity: 1, encode: (event) => event.type })
      const stream = yield* feed.subscribe()

      yield* source.publish(internal("one"))
      yield* source.publish(internal("two"))
      yield* source.publish(event("public"))

      expect(Array.from(yield* stream.pipe(Stream.take(1), Stream.runCollect))).toEqual([Agent.Event.Updated.type])
    }),
  )

  it.effect("delivers an event only to the scoped subscriber whose project owns it", () =>
    Effect.gen(function* () {
      const source = makeSource()
      const feed = yield* EventFeed.make(source.observe, {
        encode: (event) => event.id,
        projectOf: (event) =>
          Effect.succeed((event.data as { sessionID: string }).sessionID === "ses_a" ? "prj_a" : "prj_b"),
      })
      const alpha = yield* feed.subscribe({ projects: new Set(["prj_a"]) })
      const beta = yield* feed.subscribe({ projects: new Set(["prj_b"]) })
      const owner = yield* feed.subscribe()
      const alphaSeen = yield* alpha.pipe(Stream.take(1), Stream.runCollect, Effect.forkScoped)
      const betaSeen = yield* beta.pipe(Stream.take(1), Stream.runCollect, Effect.forkScoped)
      const ownerSeen = yield* owner.pipe(Stream.take(2), Stream.runCollect, Effect.forkScoped)

      yield* source.publish(status("ses_a"))
      yield* source.publish(status("ses_b"))

      expect(Array.from(yield* Fiber.join(alphaSeen))).toHaveLength(1)
      expect(Array.from(yield* Fiber.join(betaSeen))).toHaveLength(1)
      // The owner keeps the unfiltered feed, in order.
      expect(Array.from(yield* Fiber.join(ownerSeen))).toHaveLength(2)
    }),
  )

  it.effect("withholds an event it cannot attribute from a scoped subscriber", () =>
    Effect.gen(function* () {
      const source = makeSource()
      const feed = yield* EventFeed.make(source.observe, {
        encode: (event) => event.type,
        // A global or unclassified event names no session, so it has no project to compare against.
        projectOf: () => Effect.succeed(undefined),
      })
      const scoped = yield* feed.subscribe({ projects: new Set(["prj_a"]) })
      const owner = yield* feed.subscribe()
      const ownerSeen = yield* owner.pipe(Stream.take(1), Stream.runCollect, Effect.forkScoped)

      yield* source.publish(event("unattributed"))

      expect(Array.from(yield* Fiber.join(ownerSeen))).toEqual([Agent.Event.Updated.type])
      // Nothing is queued for the scoped subscriber, so its stream is still empty rather than failing.
      expect(Array.from(yield* scoped.pipe(Stream.take(0), Stream.runCollect))).toEqual([])
    }),
  )

  it.effect("ends a subscription whose scoped credential has expired", () =>
    Effect.gen(function* () {
      const source = makeSource()
      const feed = yield* EventFeed.make(source.observe, {
        encode: (event) => event.id,
        projectOf: () => Effect.succeed("prj_a"),
      })
      const expired = yield* feed.subscribe({ projects: new Set(["prj_a"]), expiresAt: Date.now() - 1 })
      const result = yield* expired.pipe(Stream.runCollect, Effect.exit, Effect.forkScoped)

      yield* source.publish(status("ses_a"))

      const exit = yield* Fiber.join(result)
      expect(Exit.isFailure(exit)).toBeTrue()
      if (Exit.isSuccess(exit)) return
      expect(Option.getOrUndefined(Exit.findErrorOption(exit))).toBeInstanceOf(EventFeed.SubscriberExpiredError)
    }),
  )

  it.effect("disconnects current subscribers after an encoding failure and continues for later subscribers", () =>
    Effect.gen(function* () {
      const source = makeSource()
      const feed = yield* EventFeed.make(source.observe, {
        encode: (event) => {
          if (event.id === Event.ID.make("evt_bad")) throw new Error("invalid event")
          return event.id
        },
      })
      const current = yield* feed.subscribe()
      const failed = yield* current.pipe(Stream.runCollect, Effect.exit, Effect.forkScoped)

      yield* source.publish(event("bad"))
      const exit = yield* Fiber.join(failed)

      const next = yield* feed.subscribe()
      const received = yield* next.pipe(Stream.take(1), Stream.runCollect, Effect.forkScoped)
      yield* source.publish(event("good"))

      expect(Exit.isFailure(exit)).toBeTrue()
      if (Exit.isSuccess(exit)) return
      expect(Option.getOrUndefined(Exit.findErrorOption(exit))).toBeInstanceOf(EventFeed.EncodingError)
      expect(Array.from(yield* Fiber.join(received))).toEqual(["evt_good"])
    }),
  )
})
