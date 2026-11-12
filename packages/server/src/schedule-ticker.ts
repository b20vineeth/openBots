import { Schedule } from "@openbots/core/schedule"
import { Effect, Layer } from "effect"

const INTERVAL = "10 seconds"

/**
 * Drives due schedules while the server is running.
 *
 * It is a scoped fiber, not a request hook: a laptop left idle still fires its reminders, and the
 * fiber stops when the application scope closes. Claiming is idempotent, so an overlapping tick
 * cannot execute the same slot twice.
 */
export const ScheduleTicker = {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const schedule = yield* Schedule.Service
      yield* Effect.forkScoped(
        Effect.forever(
          Effect.gen(function* () {
            yield* schedule
              .tick()
              .pipe(Effect.catchCause((cause) => Effect.logError("schedule tick failed", { cause })))
            yield* Effect.sleep(INTERVAL)
          }),
        ),
      )
    }),
  ),
}
