import { describe, expect, test } from "bun:test"
import { Effect, Exit } from "effect"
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

  it.live("fails the search and interrupts siblings when one root fails", () =>
    Effect.gen(function* () {
      const interrupted: number[] = []
      const exit = yield* SearchTargets.collect(targets(2), 10, (root) =>
        indexOf(root) === 0
          ? Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => interrupted.push(0))))
          : Effect.fail("timeout"),
      ).pipe(Effect.exit)
      expect(Exit.isFailure(exit)).toBe(true)
      expect(interrupted).toEqual([0])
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

  test("summarizes unreadable paths without unbounded output", () => {
    const note = SearchTargets.incompleteNote(["a: denied\nb: denied", "c: denied\nd: " + "x".repeat(400)])
    expect(note.split("\n")).toHaveLength(4)
    expect(note).toContain("4 errors, first 3 shown")
    expect(note).not.toContain("d: ")
  })
})
