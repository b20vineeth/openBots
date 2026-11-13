export * as Shutdown from "./shutdown"

import { Context, Duration, Effect, Layer } from "effect"

/** How long shutdown work may take before quitting continues without it. */
const LIMIT = Duration.seconds(10)

export interface Interface {
  readonly add: (effect: Effect.Effect<void>) => Effect.Effect<() => void>
  readonly run: Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("openbots/desktop/Shutdown") {}

/**
 * `before-quit` is prevented until `run` settles, so an effect that never completes would keep the
 * process alive for as long as it runs. The effect list is therefore bounded: shutdown gets long
 * enough for real cleanup work, and whatever is still running at the deadline is named in the log
 * instead of holding the quit open.
 */
export const layerWith = (limit: Duration.Duration) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const effects = new Set<Effect.Effect<void>>()

      const run = yield* Effect.cached(
        Effect.suspend(() => {
          const pending = new Set(effects)

          return Effect.forEach(
            pending,
            (effect) => effect.pipe(Effect.ensuring(Effect.sync(() => void pending.delete(effect)))),
            { concurrency: "unbounded", discard: true },
          ).pipe(
            Effect.timeoutOption(limit),
            Effect.flatMap(() =>
              pending.size === 0
                ? Effect.void
                : Effect.logWarning("shutdown continued before every effect settled", { pending: pending.size }),
            ),
          )
        }),
      )

      return Service.of({
        add: (effect) =>
          Effect.sync(() => {
            effects.add(effect)

            return () => effects.delete(effect)
          }),
        run,
      })
    }),
  )

export const layer = layerWith(LIMIT)
