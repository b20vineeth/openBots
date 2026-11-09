export * as SessionProviderTimeout from "./provider-timeout.js"

import { AIError, TimeoutError } from "@openbots/ai"
import { Duration, Stream } from "effect"

/**
 * Fallback inactivity limit for provider streams that do not configure `chunkTimeout`.
 * Matches the provider policy default: reasoning models can legitimately stream nothing
 * for minutes, so this is an inactivity watchdog, not a whole-request deadline.
 */
export const DEFAULT_CHUNK_TIMEOUT_MS = 15 * 60 * 1000

export const timeoutMessage = (timeoutMs: number) =>
  `The AI provider stopped responding after ${Math.round(timeoutMs / 1000)} seconds without streamed data. Retry the request.`

/**
 * Fails a provider stream when a pull waits longer than the configured inactivity limit.
 * The WebSocket transport uses the same `chunkTimeout` policy, but HTTP and CLI providers
 * otherwise wait forever: a provider that accepts the request and never responds leaves
 * the Step Running with no assistant message, no error, and a permanent Working indicator.
 * `false` explicitly disables the limit.
 */
export const apply = <A, E, R>(stream: Stream.Stream<A, E, R>, timeoutMs: number | false | undefined) => {
  if (timeoutMs === false) return stream
  const duration = timeoutMs ?? DEFAULT_CHUNK_TIMEOUT_MS
  return stream.pipe(
    Stream.timeoutOrElse({
      duration,
      orElse: () =>
        Stream.fail(
          new AIError({
            reason: new TimeoutError({
              message: timeoutMessage(duration),
              timeoutMs: duration,
            }),
          }),
        ),
    }),
  )
}

export const description = (timeoutMs: number | false | undefined) =>
  timeoutMs === false ? Duration.infinity : Duration.millis(timeoutMs ?? DEFAULT_CHUNK_TIMEOUT_MS)
