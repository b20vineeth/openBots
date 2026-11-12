import { describe, expect, test } from "bun:test"
import type { ScheduleInfo } from "@openbots/client/promise"
import { cadence, draftFields, nextRunLabel, parseModel, statusOf } from "./model"

const base: ScheduleInfo = {
  id: "sch_1" as ScheduleInfo["id"],
  title: "Nightly tests",
  prompt: "Run the tests",
  kind: "interval",
  everyMinutes: 60,
  timezone: "UTC",
  enabled: true,
  paused: false,
  time: { created: 0, updated: 0 },
}

describe("scheduler view model", () => {
  test("status follows enabled before paused", () => {
    expect(statusOf(base)).toBe("active")
    expect(statusOf({ ...base, paused: true })).toBe("paused")
    expect(statusOf({ ...base, enabled: false })).toBe("disabled")
  })

  test("next run explains why nothing is scheduled", () => {
    expect(nextRunLabel({ ...base, enabled: false }, 0)).toBe("Disabled")
    expect(nextRunLabel({ ...base, paused: true }, 0)).toBe("Paused")
    expect(nextRunLabel(base, 0)).toBe("Not scheduled")
    expect(nextRunLabel({ ...base, nextRunAt: 60_000 }, 0)).toBe("in 1 m")
    expect(nextRunLabel({ ...base, nextRunAt: 0 }, 1)).toBe("Due now")
  })

  test("cadence names the clock a schedule follows", () => {
    expect(cadence(base)).toBe("Every 1 h · UTC")
    expect(cadence({ ...base, kind: "cron", cron: "0 9 * * 1-5" })).toBe("Cron 0 9 * * 1-5 · UTC")
    expect(cadence({ ...base, kind: "once", at: Date.UTC(2026, 0, 1, 9) })).toContain("Once ·")
  })

  test("a draft omits fields that belong to another cadence", () => {
    const interval = draftFields({
      title: " Nightly ",
      prompt: "Run tests",
      projectID: "prj_one",
      agent: "",
      model: "",
      kind: "interval",
      at: "",
      everyMinutes: "90",
      cron: "0 9 * * *",
      timezone: "Europe/Berlin",
    })
    expect(interval).toEqual({
      ok: true,
      value: { title: "Nightly", prompt: "Run tests", kind: "interval", timezone: "Europe/Berlin", everyMinutes: 90 },
    })

    const cron = draftFields({
      title: "Weekday",
      prompt: "Summarize",
      projectID: "prj_one",
      agent: "",
      model: "",
      kind: "cron",
      at: "",
      everyMinutes: "90",
      cron: " 0 9 * * 1-5 ",
      timezone: "UTC",
    })
    expect(cron).toEqual({
      ok: true,
      value: { title: "Weekday", prompt: "Summarize", kind: "cron", timezone: "UTC", cron: "0 9 * * 1-5" },
    })
  })

  test("a draft is refused when its required fields are missing or impossible", () => {
    const draft = {
      title: "",
      prompt: "Run",
      projectID: "",
      agent: "",
      model: "",
      kind: "once" as const,
      at: "2020-01-01T00:00",
      everyMinutes: "60",
      cron: "",
      timezone: "UTC",
    }
    expect(draftFields(draft)).toMatchObject({ ok: false })
    expect(draftFields({ ...draft, title: "Now" })).toMatchObject({ ok: false })
    expect(draftFields({ ...draft, title: "Now", kind: "interval", everyMinutes: "0" })).toMatchObject({ ok: false })
    expect(draftFields({ ...draft, title: "Now", kind: "cron", cron: " " })).toMatchObject({ ok: false })
    expect(draftFields({ ...draft, title: "Now", timezone: "" })).toMatchObject({ ok: false })
    expect(draftFields({ ...draft, title: "Now", projectID: "" })).toMatchObject({ ok: false })
  })

  test("a model choice splits into provider and model", () => {
    expect(parseModel("anthropic/claude")).toEqual({ providerID: "anthropic", id: "claude" })
    expect(parseModel("claude")).toBeUndefined()
    expect(parseModel("/claude")).toBeUndefined()
  })
})
