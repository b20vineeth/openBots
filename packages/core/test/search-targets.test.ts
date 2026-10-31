import { describe, expect, test } from "bun:test"
import { Cause, Effect, Exit, Fiber } from "effect"
import { SearchTargets } from "@openbots/core/tool/search-targets"
import { it } from "./lib/effect"

const targets = (count: number) => Array.from({ length: count }, (_, index) => index)
const indexOf = (root: number) => root

describe("SearchTargets.collect", () => {
  it.live("merges roots in root order even when later roots finish first", () =>
    Effect.gen(function* () {
      const result = yield* SearchTargets.collect(targets(3), 10, (root) =>
        Effect.sleep(`${(3 - indexOf(root)) * 20} millis`).pipe(Effect.as([`${indexOf(root)}a`, `${indexOf(root)}b`])),
      )
      expect(result).toEqual({ items: ["0a", "0b", "1a", "1b", "2a", "2b"], truncated: false })
    }),
  )

  it.live("keeps the global limit and truncation flag of a sequential search", () =>
    Effect.gen(function* () {
      const limits: number[] = []
      const result = yield* SearchTargets.collect(targets(3), 3, (root, limit) =>
        Effect.sync(() => {
          limits.push(limit)
          return Array.from({ length: 2 }, (_, item) => `${indexOf(root)}-${item}`)
        }),
      )
      expect(result).toEqual({ items: ["0-0", "0-1", "1-0"], truncated: true })
      expect(limits.every((limit) => limit === 4)).toBe(true)
    }),
  )

  it.live("reports exactly the limit as complete", () =>
    Effect.gen(function* () {
      const result = yield* SearchTargets.collect(targets(2), 4, (root) =>
        Effect.succeed([`${indexOf(root)}-0`, `${indexOf(root)}-1`]),
      )
      expect(result).toEqual({ items: ["0-0", "0-1", "1-0", "1-1"], truncated: false })
    }),
  )

  it.live("stops later roots once earlier roots already exceed the limit", () =>
    Effect.gen(function* () {
      const interrupted: number[] = []
      const result = yield* SearchTargets.collect(targets(3), 2, (root) =>
        indexOf(root) === 0
          ? Effect.succeed(["0-0", "0-1", "0-2"])
          : Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => interrupted.push(indexOf(root))))),
      )
      expect(result).toEqual({ items: ["0-0", "0-1"], truncated: true })
      expect(interrupted.sort()).toEqual([1, 2])
    }),
  )

  it.live("waits for an earlier slow root before trusting a full later root", () =>
    Effect.gen(function* () {
      const result = yield* SearchTargets.collect(targets(2), 1, (root) =>
        indexOf(root) === 0 ? Effect.sleep("40 millis").pipe(Effect.as(["slow"])) : Effect.succeed(["fast-0", "fast-1"]),
      )
      expect(result).toEqual({ items: ["slow"], truncated: true })
    }),
  )

  it.live("discards a speculative later-root failure after the prefix fills the limit", () =>
    Effect.gen(function* () {
      const result = yield* SearchTargets.collect(targets(3), 2, (root) =>
        indexOf(root) === 0
          ? Effect.sleep("20 millis").pipe(Effect.as(["0-0", "0-1", "0-2"]))
          : Effect.fail(`late-${indexOf(root)}`),
      )
      expect(result).toEqual({ items: ["0-0", "0-1"], truncated: true })
    }),
  )

  it.live("fails when a required root fails before the prefix fills the limit", () =>
    Effect.gen(function* () {
      const interrupted: number[] = []
      const exit = yield* SearchTargets.collect(targets(3), 10, (root) =>
        root === 0
          ? Effect.succeed(["0-0"])
          : root === 1
            ? Effect.fail("root-1 failed")
            : Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => interrupted.push(root)))),
      ).pipe(Effect.exit)
      expect(Exit.isFailure(exit)).toBe(true)
      if (!Exit.isFailure(exit)) return
      expect(Cause.squash(exit.cause)).toBe("root-1 failed")
      expect(interrupted).toEqual([2])
    }),
  )

  it.live("preserves an earlier required failure when later roots succeed", () =>
    Effect.gen(function* () {
      const exit = yield* SearchTargets.collect(targets(2), 10, (root) =>
        root === 0 ? Effect.fail("root-0 timed out") : Effect.succeed(["1-0"]),
      ).pipe(Effect.exit)
      expect(Exit.isFailure(exit)).toBe(true)
      if (!Exit.isFailure(exit)) return
      expect(Cause.squash(exit.cause)).toBe("root-0 timed out")
    }),
  )

  it.live("waits for root cleanup before returning", () =>
    Effect.gen(function* () {
      let cleaned = 0
      const result = yield* SearchTargets.collect(targets(3), 1, (root) =>
        root === 0
          ? Effect.succeed(["0-0", "0-1"])
          : Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => cleaned++))),
      )
      expect(result).toEqual({ items: ["0-0"], truncated: true })
      expect(cleaned).toBe(2)
    }),
  )

  it.live("propagates caller interruption after cleaning up every root", () =>
    Effect.gen(function* () {
      const interrupted: number[] = []
      const fiber = yield* SearchTargets.collect(targets(3), 10, (root) =>
        Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => interrupted.push(root)))),
      ).pipe(Effect.forkChild({ startImmediately: true }))
      yield* Effect.sleep("20 millis")
      yield* Fiber.interrupt(fiber)
      expect(interrupted.sort()).toEqual([0, 1, 2])
    }),
  )

  it.live("bounds how many roots search at once", () =>
    Effect.gen(function* () {
      let active = 0
      let peak = 0
      yield* SearchTargets.collect(targets(10), 100, () =>
        Effect.gen(function* () {
          active++
          peak = Math.max(peak, active)
          yield* Effect.sleep("10 millis")
          active--
          return []
        }),
      )
      expect(peak).toBe(SearchTargets.ROOT_CONCURRENCY)
    }),
  )

  it.live("can be given a lower concurrency bound", () =>
    Effect.gen(function* () {
      let active = 0
      let peak = 0
      yield* SearchTargets.collect(
        targets(4),
        100,
        () =>
          Effect.gen(function* () {
            active++
            peak = Math.max(peak, active)
            yield* Effect.sleep("10 millis")
            active--
            return []
          }),
        { concurrency: 1 },
      )
      expect(peak).toBe(1)
    }),
  )

  it.live("returns an empty result without searching when there are no roots", () =>
    Effect.gen(function* () {
      let searched = false
      const result = yield* SearchTargets.collect([], 10, () => {
        searched = true
        return Effect.succeed([])
      })
      expect(result).toEqual({ items: [], truncated: false })
      expect(searched).toBe(false)
    }),
  )

  test("summarizes unreadable paths without unbounded output", () => {
    const note = SearchTargets.incompleteNote(["a: denied\nb: denied", "c: denied\nd: " + "x".repeat(400)])
    expect(note.split("\n")).toHaveLength(4)
    expect(note).toContain("4 errors, first 3 shown")
    expect(note).not.toContain("d: ")
  })

  test("deduplicates repeated unreadable paths while preserving root order", () => {
    const note = SearchTargets.incompleteNote(["a: denied\nb: denied", "a: denied\nc: denied\nd: denied"])
    expect(note).toContain("4 errors")
    expect(note.split("\n").filter((line) => line.includes("denied"))).toEqual([
      "  a: denied",
      "  b: denied",
      "  c: denied",
    ])
  })
})
