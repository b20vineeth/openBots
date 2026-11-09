import { describe, expect, test } from "bun:test"
import { AIError } from "@openbots/ai"
import { Effect, Exit, Option, Stream } from "effect"
import { SessionProviderTimeout } from "@openbots/core/session/runner/provider-timeout"

describe("SessionProviderTimeout", () => {
  test("fails a stalled provider stream with a timeout error", async () => {
    const exit = await Effect.runPromiseExit(
      Stream.concat(Stream.make(1), Stream.never).pipe(
        (stream) => SessionProviderTimeout.apply(stream, 20),
        Stream.runCollect,
      ),
    )

    expect(exit._tag).toBe("Failure")
    const failure = exit._tag === "Failure" ? Option.getOrUndefined(Exit.findErrorOption(exit)) : undefined
    expect(failure).toBeInstanceOf(AIError)
    expect(failure?.reason._tag).toBe("Timeout")
    expect(failure?.message).toContain("stopped responding")
    expect(failure?.message).toContain("Retry the request")
  })

  test("leaves a progressing stream untouched", async () => {
    const values = await Effect.runPromise(
      SessionProviderTimeout.apply(Stream.make(1, 2, 3), 1_000).pipe(Stream.runCollect),
    )

    expect(Array.from(values)).toEqual([1, 2, 3])
  })

  test("an explicit false disables the inactivity limit", async () => {
    const values = await Effect.runPromise(
      SessionProviderTimeout.apply(Stream.make("a", "b"), false).pipe(Stream.runCollect),
    )

    expect(Array.from(values)).toEqual(["a", "b"])
  })

  test("names the elapsed inactivity window in the failure message", () => {
    expect(SessionProviderTimeout.timeoutMessage(1_000)).toContain("1 seconds")
  })
})
