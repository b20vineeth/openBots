import { describe, expect, test } from "bun:test"
import { missedSlots } from "@openbots/core/schedule"

const timing = { kind: "interval" as const, timezone: "UTC" }

describe("missed occurrences", () => {
  test("an on-time tick has nothing to record", () => {
    expect(missedSlots({ ...timing, everyMinutes: 5 }, 1_000_000, 1_000_000, 50)).toEqual([])
    // A tick inside the grace window still belongs to its own slot.
    expect(missedSlots({ ...timing, everyMinutes: 5 }, 1_000_000, 1_030_000, 50)).toEqual([])
  })

  test("lists the interval occurrences a gap skipped, exclusive of the claimed slot", () => {
    // Five-minute interval, claim was thirty minutes ago: five later occurrences were missed.
    expect(missedSlots({ ...timing, everyMinutes: 5 }, 0, 1_800_000, 50)).toEqual([
      300_000, 600_000, 900_000, 1_200_000, 1_500_000,
    ])
  })

  test("stops at the limit so a long shutdown stays bounded", () => {
    expect(missedSlots({ ...timing, everyMinutes: 5 }, 0, 24 * 60 * 60_000, 3)).toEqual([
      300_000, 600_000, 900_000,
    ])
  })

  test("counts cron occurrences in the schedule's own zone", () => {
    const hourly = { kind: "cron" as const, timezone: "UTC", cron: "0 * * * *" }

    expect(missedSlots(hourly, Date.UTC(2026, 0, 1, 0), Date.UTC(2026, 0, 1, 4, 30), 10)).toEqual([
      Date.UTC(2026, 0, 1, 1),
      Date.UTC(2026, 0, 1, 2),
      Date.UTC(2026, 0, 1, 3),
      Date.UTC(2026, 0, 1, 4),
    ])
  })

  test("a one-time schedule has no missed occurrences after its instant", () => {
    expect(missedSlots({ ...timing, kind: "once", at: 1_000 }, 1_000, 10_000, 50)).toEqual([])
  })

  test("a gap across a DST change counts wall-clock occurrences once each", () => {
    // 2026-03-08 is the US spring-forward date; an hourly New York schedule loses one wall-clock hour
    // but must still record each real occurrence once, never twice.
    const hourly = { kind: "cron" as const, timezone: "America/New_York", cron: "0 * * * *" }
    const missed = missedSlots(hourly, Date.UTC(2026, 2, 8, 5), Date.UTC(2026, 2, 8, 10), 20)

    expect(missed).toEqual([
      Date.UTC(2026, 2, 8, 6),
      Date.UTC(2026, 2, 8, 7),
      Date.UTC(2026, 2, 8, 8),
      Date.UTC(2026, 2, 8, 9),
    ])
    expect(new Set(missed).size).toBe(missed.length)
  })
})
