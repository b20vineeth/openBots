import { expect, test } from "bun:test"
import { Deferred, Effect, Exit, Fiber, Ref } from "effect"
import { Tool } from "@openbots/schema/tool"
import { createActionQueue } from "../src/queue.js"

const started = (log: string[], name: string, release: Deferred.Deferred<void>) =>
  Effect.gen(function* () {
    log.push(`start:${name}`)
    yield* Deferred.await(release)
    log.push(`end:${name}`)

    return name
  })

test("actions for one tab run one at a time, in dispatch order", async () => {
  const queue = createActionQueue()
  const log: string[] = []
  const first = await Effect.runPromise(Deferred.make<void>())
  const second = await Effect.runPromise(Deferred.make<void>())

  await Effect.runPromise(
    Effect.gen(function* () {
      const a = yield* Effect.forkChild(queue.run("tab", started(log, "a", first)))
      yield* Effect.yieldNow
      const b = yield* Effect.forkChild(queue.run("tab", started(log, "b", second)))
      // b is queued behind a and has not touched the page.
      yield* Effect.yieldNow
      yield* Effect.yieldNow
      expect(log).toEqual(["start:a"])

      yield* Deferred.succeed(first, undefined)
      yield* Fiber.join(a)
      yield* Effect.yieldNow
      expect(log).toEqual(["start:a", "end:a", "start:b"])

      yield* Deferred.succeed(second, undefined)
      yield* Fiber.join(b)
    }),
  )

  expect(log).toEqual(["start:a", "end:a", "start:b", "end:b"])
})

test("different tabs run side by side", async () => {
  const queue = createActionQueue()
  const log: string[] = []
  const release = await Effect.runPromise(Deferred.make<void>())

  await Effect.runPromise(
    Effect.gen(function* () {
      const a = yield* Effect.forkChild(queue.run("tab-a", started(log, "a", release)))
      const b = yield* Effect.forkChild(queue.run("tab-b", started(log, "b", release)))
      yield* Effect.yieldNow
      yield* Effect.yieldNow
      // Neither tab waits for the other.
      expect(log.sort()).toEqual(["start:a", "start:b"])
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.join(a)
      yield* Fiber.join(b)
    }),
  )
})

test("waiting actions are bounded instead of unbounded", async () => {
  const queue = createActionQueue(2)
  const release = await Effect.runPromise(Deferred.make<void>())
  const outcomes = await Effect.runPromise(
    Effect.gen(function* () {
      const running = yield* Effect.forkChild(queue.run("tab", Deferred.await(release)))
      yield* Effect.yieldNow
      const waiting = yield* Effect.forkChild(queue.run("tab", Deferred.await(release)))
      yield* Effect.yieldNow
      const refused = yield* Effect.exit(queue.run("tab", Effect.void))
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.join(running)
      yield* Fiber.join(waiting)

      return refused
    }),
  )

  expect(Exit.isFailure(outcomes)).toBe(true)
  if (Exit.isFailure(outcomes)) expect(outcomes.cause.toString()).toContain("browser.busy")
})

test("a failed action still wakes the one behind it", async () => {
  const queue = createActionQueue()
  const log: string[] = []

  const second = await Effect.runPromise(
    Effect.gen(function* () {
      const failed = yield* Effect.exit(
        queue.run("tab", Effect.gen(function* () {
          log.push("start:failed")
          return yield* new Tool.Error({ message: "click refused" })
        })),
      )
      expect(Exit.isFailure(failed)).toBe(true)

      return yield* queue.run("tab", Effect.sync(() => log.push("ran:next")))
    }),
  )

  expect(second).toBe(2)
  expect(log).toEqual(["start:failed", "ran:next"])
})

test("an interrupted action releases the next one and frees its slot", async () => {
  const queue = createActionQueue(1)
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const hanging = yield* Effect.forkChild(queue.run("tab", Effect.never))
      yield* Effect.yieldNow
      yield* Fiber.interrupt(hanging)
      // A full queue would refuse this if the interrupted action kept its slot.
      const ran = yield* Ref.make(false)
      yield* queue.run("tab", Ref.set(ran, true))

      return yield* Ref.get(ran)
    }),
  )

  expect(result).toBe(true)
})

test("the value and failure of the action reach the caller unchanged", async () => {
  const queue = createActionQueue()

  expect(await Effect.runPromise(queue.run("tab", Effect.succeed(42)))).toBe(42)

  const failed = await Effect.runPromise(Effect.exit(queue.run("tab", Effect.fail("page gone" as never))))
  expect(Exit.isFailure(failed)).toBe(true)
})
