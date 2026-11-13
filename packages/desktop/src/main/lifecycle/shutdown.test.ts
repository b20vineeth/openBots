import { describe, expect, test } from "bun:test"
import { Duration, Effect, Option, Ref } from "effect"
import { Shutdown } from "./shutdown"

describe("Shutdown", () => {
  test("runs every registered effect once, however often the quit is awaited", async () => {
    const ran = await Effect.runPromise(
      Effect.gen(function* () {
        const shutdown = yield* Shutdown.Service
        const seen = yield* Ref.make<string[]>([])
        yield* shutdown.add(Ref.update(seen, (list) => [...list, "first"]))
        yield* shutdown.add(Ref.update(seen, (list) => [...list, "second"]))
        yield* Effect.all([shutdown.run, shutdown.run], { concurrency: "unbounded" })

        return yield* Ref.get(seen)
      }).pipe(Effect.provide(Shutdown.layer)),
    )

    expect(ran.sort()).toEqual(["first", "second"])
  })

  test("stops waiting for an effect that never settles", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const shutdown = yield* Shutdown.Service
        const started = yield* Ref.make(false)
        // The quit is prevented until the run settles, so an effect of this shape is the whole
        // difference between an application that exits and one that has to be killed.
        yield* shutdown.add(Ref.set(started, true).pipe(Effect.andThen(Effect.never)))
        const settled = yield* Effect.timeoutOption(shutdown.run, Duration.seconds(2))

        return { settled: Option.isSome(settled), started: yield* Ref.get(started) }
      }).pipe(Effect.provide(Shutdown.layerWith(Duration.millis(50)))),
    )

    expect(result.started).toBe(true)
    expect(result.settled).toBe(true)
  })

  test("waits for a cleanup that settles inside the bound", async () => {
    const cleaned = await Effect.runPromise(
      Effect.gen(function* () {
        const shutdown = yield* Shutdown.Service
        const state = yield* Ref.make("open")
        yield* shutdown.add(Effect.sleep(Duration.millis(20)).pipe(Effect.andThen(Ref.set(state, "closed"))))
        yield* shutdown.run

        return yield* Ref.get(state)
      }).pipe(Effect.provide(Shutdown.layerWith(Duration.seconds(1)))),
    )

    expect(cleaned).toBe("closed")
  })
})
