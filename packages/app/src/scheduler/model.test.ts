import { describe, expect, test } from "bun:test"
import type { ScheduleInfo, ScheduleRun } from "@openbots/client/promise"
import {
  cadence,
  dashboardStats,
  dirtyDraft,
  draftFields,
  draftFrom,
  duplicateDraft,
  folderName,
  folderOf,
  nextRunLabel,
  parseModel,
  recentRuns,
  runEntries,
  scheduleTemplates,
  statusOf,
  upcomingSchedules,
} from "./model"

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

const run = (id: string, status: ScheduleRun["status"], started: number): ScheduleRun => ({
  id: id as ScheduleRun["id"],
  scheduleID: base.id,
  trigger: "manual",
  status,
  slot: started,
  attempt: 1,
  time: { started, completed: started + 1_000 },
})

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

  test("dashboard statistics come from schedules, health, and loaded runs", () => {
    expect(
      dashboardStats({
        schedules: [base, { ...base, id: "sch_2" as ScheduleInfo["id"], paused: true }],
        runs: { [base.id]: [run("run_1", "failed", 1), run("run_2", "succeeded", 2)] },
        health: {
          pid: 1,
          startedAt: 0,
          heartbeatAt: 2,
          tickCount: 3,
          pending: 1,
          active: 2,
          schedules: 2,
        },
      }),
    ).toEqual({ total: 2, active: 1, running: 2, failed: 1 })
  })

  test("history pairs each run with its schedule and sorts newest first", () => {
    const other = { ...base, id: "sch_2" as ScheduleInfo["id"], title: "Other" }
    const runs = { [base.id]: [run("run_1", "succeeded", 1)], [other.id]: [run("run_2", "failed", 5)] }
    expect(runEntries([base, other], runs).map((entry) => entry.run.id)).toEqual(["run_1", "run_2"])
    expect(recentRuns([base, other], runs).map((entry) => entry.schedule.title)).toEqual(["Other", "Nightly tests"])
  })

  test("upcoming keeps only active schedules with a next slot, soonest first", () => {
    const soon = { ...base, id: "sch_2" as ScheduleInfo["id"], nextRunAt: 100 }
    const later = { ...base, id: "sch_3" as ScheduleInfo["id"], nextRunAt: 200 }
    const paused = { ...base, id: "sch_4" as ScheduleInfo["id"], paused: true, nextRunAt: 50 }
    expect(upcomingSchedules([later, paused, base, soon]).map((item) => item.id)).toEqual(["sch_2", "sch_3"])
  })

  test("a duplicate keeps its target and cadence but gets a new identity and name", () => {
    const source = {
      ...base,
      title: "Weekly report",
      projectID: "prj_one" as NonNullable<ScheduleInfo["projectID"]>,
      agent: "build" as NonNullable<ScheduleInfo["agent"]>,
      model: { providerID: "anthropic", id: "claude" },
      nextRunAt: 123,
      sessionID: "ses_existing",
    }
    const draft = duplicateDraft(source)
    expect(draft).toMatchObject({
      title: "Weekly report copy",
      prompt: source.prompt,
      projectID: "prj_one",
      agent: "build",
      model: "anthropic/claude",
      kind: "interval",
      everyMinutes: "60",
      timezone: "UTC",
    })
    expect(draft.id).toBeUndefined()
  })

  test("daily, weekly and monthly schedules are backed by cron expressions", () => {
    expect(scheduleTemplates.map((template) => template.id)).toEqual(["daily", "weekdays", "weekly", "monthly"])
    expect(scheduleTemplates.find((template) => template.id === "daily")?.cron).toBe("0 9 * * *")
    expect(scheduleTemplates.find((template) => template.id === "weekly")?.cron).toBe("0 9 * * 1")
    expect(scheduleTemplates.find((template) => template.id === "monthly")?.cron).toBe("0 9 1 * *")
  })

  test("a folder is the project root, with no schedule-level override", () => {
    expect(folderOf(base, [])).toBeUndefined()
    expect(folderName(undefined)).toBe("—")
    expect(folderName("C:\\work\\repo")).toBe("repo")
    expect(folderName("/home/me/repo")).toBe("repo")
  })

  test("an unchanged draft is clean, and any field change makes it dirty", () => {
    const draft = draftFrom(base)
    expect(dirtyDraft(draft, draftFrom(base))).toBe(false)
    expect(dirtyDraft({ ...draft, title: "Changed" }, draft)).toBe(true)
  })
})
