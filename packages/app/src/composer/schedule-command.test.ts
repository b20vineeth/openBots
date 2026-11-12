import type { ScheduleInfo } from "@openbots/client/promise"
import { describe, expect, test } from "bun:test"
import {
  draftForCreate,
  draftForUpdate,
  matchSchedules,
  parseScheduleRequest,
  scheduleCommands,
  SCHEDULE_SLASH,
  timeChangeNeedsCadence,
} from "./schedule-command"

const schedule = (overrides: Partial<ScheduleInfo>): ScheduleInfo =>
  ({
    id: "sch_test",
    title: "Nightly regression",
    prompt: "Run the regression suite",
    kind: "cron",
    cron: "0 21 * * *",
    timezone: "Europe/Berlin",
    enabled: true,
    paused: false,
    time: { created: 0, updated: 0 },
    ...overrides,
  }) as ScheduleInfo

describe("/schedule command", () => {
  test("registers exactly one argument-bearing slash for the composer", () => {
    const opened: (string | undefined)[] = []
    const options = scheduleCommands({
      title: "Scheduler",
      description: "Create or manage schedules with plain language",
      category: "Scheduler",
      open: (input) => void opened.push(input),
    })

    expect(options).toHaveLength(1)
    expect(options[0]).toMatchObject({
      id: "schedule.open",
      title: "Scheduler",
      category: "Scheduler",
      slash: SCHEDULE_SLASH,
      slashArguments: true,
    })
    expect(SCHEDULE_SLASH).toBe("schedule")

    void options[0]!.onSelect?.("slash", "pause nightly regression")
    expect(opened).toEqual(["pause nightly regression"])
  })

  test("interprets a nightly create request", () => {
    const request = parseScheduleRequest("create booking every night at 8pm", new Date("2026-11-12T10:00:00"))

    expect(request.intent).toBe("create")
    expect(request.title).toBe("Booking")
    expect(request.prompt).toBe("booking")
    expect(request.cadence).toEqual({ kind: "daily", hour: 20, minute: 0 })

    const trailing = parseScheduleRequest("create QA check nightly at 11:59pm")
    expect(trailing.title).toBe("QA check")
    expect(trailing.cadence).toEqual({ kind: "daily", hour: 23, minute: 59 })

    const actionWordName = parseScheduleRequest("create Cancel check every night at 8pm")
    expect(actionWordName.title).toBe("Cancel check")
    expect(actionWordName.prompt).toBe("Cancel check")
  })

  test("interprets a weekly create request and removes the action verb from the task", () => {
    const request = parseScheduleRequest("schedule run Java code review every Monday at 9am")

    expect(request.intent).toBe("create")
    expect(request.title).toBe("Java code review")
    expect(request.prompt).toBe("Java code review")
    expect(request.cadence).toEqual({ kind: "weekly", weekdays: [1], hour: 9, minute: 0 })
  })

  test("interprets weekdays and monthly day-of-month cadences", () => {
    const weekdays = parseScheduleRequest("create test sweep every weekday at 9:30am")
    expect(weekdays.cadence).toEqual({ kind: "weekly", weekdays: [1, 2, 3, 4, 5], hour: 9, minute: 30 })

    const monthly = parseScheduleRequest("create report monthly on the 1st at 7:30am")
    expect(monthly.cadence).toEqual({ kind: "monthly", day: 1, hour: 7, minute: 30 })
    expect(monthly.title).toBe("Report")

    const namedMonthly = parseScheduleRequest("create Monthly check monthly on the 1st at 8am")
    expect(namedMonthly.cadence).toEqual({ kind: "monthly", day: 1, hour: 8, minute: 0 })
    expect(namedMonthly.title).toBe("Monthly check")
  })

  test("interprets fixed intervals", () => {
    expect(parseScheduleRequest("create test sweep every 30 minutes").cadence).toEqual({
      kind: "interval",
      everyMinutes: 30,
    })
    expect(parseScheduleRequest("create test sweep every 2 hours").cadence).toEqual({
      kind: "interval",
      everyMinutes: 120,
    })
  })

  test("interprets one-time dates", () => {
    const now = new Date("2026-11-12T10:00:00")
    const request = parseScheduleRequest("create deploy tomorrow at 6pm", now)

    expect(request.intent).toBe("create")
    expect(request.title).toBe("Deploy")
    expect(request.cadence?.kind).toBe("once")
    if (request.cadence?.kind === "once") expect(request.cadence.at).toBeGreaterThan(now.getTime())
  })

  test("lists schedules without treating my schedules as a task name", () => {
    const request = parseScheduleRequest("show my schedules")

    expect(request.intent).toBe("list")
    expect(request.target).toBeUndefined()
    expect(request.cadence).toBeUndefined()
  })

  test("pauses and updates by schedule name", () => {
    const paused = parseScheduleRequest("pause nightly regression")
    expect(paused.intent).toBe("pause")
    expect(paused.target).toBe("nightly regression")

    const updated = parseScheduleRequest("change booking to 9pm")
    expect(updated.intent).toBe("update")
    expect(updated.target).toBe("booking")
    expect(updated.time).toEqual({ hour: 21, minute: 0 })
    expect(updated.cadence).toBeUndefined()
  })

  test("resolves history and an explicit target", () => {
    const request = parseScheduleRequest("show history for nightly regression")
    expect(request.intent).toBe("history")
    expect(request.target).toBe("nightly regression")
  })

  test("keeps an IANA timezone instead of converting it to a fixed offset", () => {
    const request = parseScheduleRequest("create backup every day at 2am in Europe/Berlin")
    expect(request.timezone).toBe("Europe/Berlin")
    expect(request.cadence).toEqual({ kind: "daily", hour: 2, minute: 0 })
    expect(request.title).toBe("Backup")
  })

  test("extracts project and agent names from the request", () => {
    const request = parseScheduleRequest(
      "create audit for project Alpha using agent Reviewer every Monday at 10am",
    )
    expect(request.project).toBe("Alpha")
    expect(request.agent).toBe("Reviewer")
    expect(request.title).toBe("Audit")
    expect(request.cadence).toEqual({ kind: "weekly", weekdays: [1], hour: 10, minute: 0 })
  })

  test("asks for clarification when a cadence has no time", () => {
    const request = parseScheduleRequest("create report every Monday")
    expect(request.intent).toBe("create")
    expect(request.clarify).toContain("What time")
    expect(request.cadence).toEqual({ kind: "weekly", weekdays: [1], hour: 9, minute: 0 })
  })

  test("asks for clarification when a mutating action has no target", () => {
    const request = parseScheduleRequest("pause")
    expect(request.intent).toBe("pause")
    expect(request.clarify).toContain("Which schedule")
  })

  test("does not mistake a schedule called nightly for a cadence in an action", () => {
    const request = parseScheduleRequest("pause nightly")
    expect(request.intent).toBe("pause")
    expect(request.target).toBe("nightly")
  })

  test("keeps an update's recurrence when it is changed together with time", () => {
    const request = parseScheduleRequest("change booking to every Wednesday at 6:30pm")
    expect(request.intent).toBe("update")
    expect(request.target).toBe("booking")
    expect(request.cadence).toEqual({ kind: "weekly", weekdays: [3], hour: 18, minute: 30 })
  })
})

describe("schedule drafts", () => {
  test("maps an interpreted cadence onto the existing Draft fields", () => {
    const request = parseScheduleRequest("create booking every Monday at 9am with timezone America/New_York")
    const draft = draftForCreate(request, "prj_1")

    expect(draft).toMatchObject({
      title: "Booking",
      prompt: "booking",
      projectID: "prj_1",
      kind: "cron",
      cron: "0 9 * * 1",
      timezone: "America/New_York",
    })
  })

  test("maps intervals and one-time runs", () => {
    expect(draftForCreate(parseScheduleRequest("create sweep every 45 minutes"), "prj_1")).toMatchObject({
      kind: "interval",
      everyMinutes: "45",
    })
    const once = draftForCreate(parseScheduleRequest("create deploy tomorrow at 6pm"), "prj_1")
    expect(once.kind).toBe("once")
    expect(once.at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  test("an update time changes cron hour/minute without changing its cadence", () => {
    const draft = draftForUpdate(schedule({}), parseScheduleRequest("change nightly regression to 10pm"))
    expect(draft.kind).toBe("cron")
    expect(draft.cron).toBe("0 22 * * *")
    expect(draft.at).toBeDefined()
  })

  test("detects a time-only change on an interval schedule", () => {
    expect(
      timeChangeNeedsCadence(
        schedule({ kind: "interval", everyMinutes: 60, cron: undefined }),
        parseScheduleRequest("change nightly regression to 9pm"),
      ),
    ).toBe(true)
  })

  test("matches exact names before fuzzy names", () => {
    const schedules = [
      schedule({ id: "sch_a", title: "Nightly regression" }),
      schedule({ id: "sch_b", title: "Nightly regression extended" }),
    ]
    expect(matchSchedules(schedules, "nightly regression").map((item) => item.id)).toEqual(["sch_a"])
    expect(matchSchedules(schedules, "regression")).toHaveLength(2)
    expect(matchSchedules(schedules, "missing")).toHaveLength(0)
  })
})
