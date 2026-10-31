export * as BrowserQueue from "./queue.js"

import { Tool } from "@openbots/schema/tool"
import { Deferred, Effect } from "effect"

/**
 * Runs one action at a time per key, in dispatch order.
 *
 * A page action depends on the ones before it in the same tab: a click may rely on the fill before
 * it, and a navigation invalidates the refs a later click would use. Running them at once lets the
 * page see an order nobody asked for. Actions for different tabs still run side by side.
 *
 * The queue is bounded, so a stuck page cannot accumulate work without limit, and an interrupted
 * action still wakes the one behind it.
 */
export function createActionQueue(limit = 8) {
  const tails = new Map<string, Deferred.Deferred<void>>()
  const waiting = new Map<string, number>()

  return {
    run<A, E, R>(key: string, action: Effect.Effect<A, E, R>): Effect.Effect<A, E | Tool.Error, R> {
      return Effect.suspend((): Effect.Effect<A, E | Tool.Error, R> => {
        const queued = waiting.get(key) ?? 0
        if (queued >= limit)
          return Effect.fail(
            new Tool.Error({
              message: `[browser.busy] ${queued} actions are already waiting for this tab. Let them finish and read the page with browser.snapshot({ tabID }) instead of starting more work on it.`,
            }),
          )
        waiting.set(key, queued + 1)

        return Effect.gen(function* () {
          const previous = tails.get(key)
          const mine = yield* Deferred.make<void>()
          tails.set(key, mine)

          return yield* Effect.ensuring(
            Effect.gen(function* () {
              // Waiting keeps this action in the order it was dispatched in, not the order it woke.
              if (previous) yield* Deferred.await(previous)

              return yield* action
            }),
            Effect.sync(() => {
              const remaining = (waiting.get(key) ?? 1) - 1
              if (remaining > 0) waiting.set(key, remaining)
              else waiting.delete(key)
              if (tails.get(key) === mine) tails.delete(key)
              // Wake the next action even when this one failed or was interrupted.
              Deferred.doneUnsafe(mine, Effect.void)
            }),
          )
        })
      })
    },
  }
}

export type ActionQueue = ReturnType<typeof createActionQueue>
