import { describe, expect, test } from "bun:test"
import { nextRunAt, status } from "@openbots/core/schedule"

const timing = {
  kind: "interval" as const,
  timezone: "UTC",
}

describe("schedule planning", () => {
  test("status is derived from enabled before paused", () => {
    expect(status({ enabled: true, paused: false })).toBe("active")
    expect(status({ enabled: true, paused: true })).toBe("paused")
    expect(status({ enabled: false, paused: false })).toBe("disabled")
    expect(status({ enabled: false, paused: true })).toBe("disabled")
  })

  test("a one-time schedule only runs while its instant is in the future", () => {
    expect(nextRunAt({ ...timing, kind: "once", at: 10_000 }, 9_999)).toBe(10_000)
    expect(nextRunAt({ ...timing, kind: "once", at: 10_000 }, 10_000)).toBeNull()
    expect(nextRunAt({ ...timing, kind: "once", at: 10_000 }, 10_001)).toBeNull()
    expect(nextRunAt({ ...timing, kind: "once" }, 0)).toBeNull()
  })

  test("an interval is planned from the completed slot", () => {
    expect(nextRunAt({ ...timing, everyMinutes: 30 }, 1_000)).toBe(1_801_000)
    expect(nextRunAt({ ...timing, everyMinutes: undefined }, 1_000)).toBeNull()
  })

  test("cron fields are read in the requested IANA zone across DST", () => {
    // 09:00 New York is 14:00 UTC in January (EST) and 13:00 UTC in July (EDT).
    expect(nextRunAt({ ...timing, kind: "cron", cron: "0 9 * * *", timezone: "America/New_York" }, Date.UTC(2026, 0, 1))).toBe(
      Date.UTC(2026, 0, 1, 14),
    )
    expect(nextRunAt({ ...timing, kind: "cron", cron: "0 9 * * *", timezone: "America/New_York" }, Date.UTC(2026, 6, 1))).toBe(
      Date.UTC(2026, 6, 1, 13),
    )
  })

  test("monthly cron advances to the first matching day", () => {
    expect(nextRunAt({ ...timing, kind: "cron", cron: "0 9 1 * *", timezone: "UTC" }, Date.UTC(2026, 0, 15))).toBe(
      Date.UTC(2026, 1, 1, 9),
    )
  })

  test("an invalid cron expression has no next run", () => {
    expect(nextRunAt({ ...timing, kind: "cron", cron: "not cron", timezone: "UTC" }, 0)).toBeNull()
  })
})
