import { describe, expect, test } from "bun:test"
import type { Replay } from "@openbots/schema/replay"
import {
  checkpoints,
  fingerprint,
  type Evidence,
  type Plan,
  type TaskState,
  type TimelineEntry,
} from "../src/session/replay.js"
import {
  compare,
  events,
  frame,
  integrity,
  lineage,
  windowOf,
  type TimelineInput,
} from "../src/session/replay-timeline.js"

const plan: Plan = { id: "plan-1", tasks: ["t1", "t2"], entries: [{ id: "t1" }, { id: "t2", parent: "t1" }] }
const tasks: readonly TaskState[] = [
  { taskID: "t1", status: "completed", attempt: 1, agent: "builder", startedAt: 10, completedAt: 20 },
  { taskID: "t2", status: "failed", attempt: 1, agent: "builder", startedAt: 30, completedAt: 40, error: "build failed" },
]
const evidence: readonly Evidence[] = [
  { planID: "plan-1", taskID: "t1", attempt: 1, type: "command", reference: "bun test", status: "verified", timeCreated: 12 },
  { planID: "plan-1", taskID: "t2", attempt: 1, type: "unit_test", reference: "test/x.ts", status: "failed", timeCreated: 42 },
]
const timeline: readonly TimelineEntry[] = [
  { id: "1", taskID: "t1", attempt: 1, kind: "task_started", at: 10, initiator: "scheduler" },
]
const fingerprintOf = fingerprint({ head: "abc123", branch: "main", dirty: false, paths: [] })

const input = (overrides: Partial<TimelineInput> = {}): TimelineInput => ({
  sessionID: "ses-1",
  projectID: "proj-1",
  plan,
  tasks,
  evidence,
  timeline,
  ...overrides,
})

describe("execution timeline", () => {
  test("orders recorded boundaries by time with a contiguous sequence", () => {
    const found = events(input())
    expect(found.map((event) => event.sequence)).toEqual([0, 1, 2, 3, 4])
    expect(found.map((event) => event.type)).toEqual([
      "task_started",
      "tool_completed",
      "task_completed",
      "task_failed",
      "verification_completed",
    ])
    expect(found[3]?.error).toBe("build failed")
    expect(found[2]?.duration).toBe(10)
  })

  test("the same rows always produce the same event IDs", () => {
    expect(events(input())).toEqual(events(input()))
  })

  test("a duplicated timeline row cannot create a second event", () => {
    const found = events(input({ timeline: [...timeline, ...timeline] }))
    expect(found.filter((event) => event.type === "task_started")).toHaveLength(1)
    expect(new Set(found.map((event) => event.id)).size).toBe(found.length)
  })

  test("events cite the checkpoint they belong to", () => {
    const found = events(
      input({
        checkpoints: checkpoints({
          sessionID: "ses-1",
          projectID: "proj-1",
          plan,
          tasks,
          evidence,
          fingerprint: fingerprintOf,
        }),
      }),
    )
    expect(found.find((event) => event.type === "task_completed")?.checkpointID).toBe(
      "cp:plan-1:t1:1:task_completed",
    )
    expect(found.find((event) => event.type === "task_failed")?.checkpointID).toBe(
      "cp:plan-1:t2:1:task_failed",
    )
  })

  test("a folded verification record is marked reconstructed, not recorded", () => {
    const found = events(
      input({
        verification: [{ taskID: "t1", attempt: 1, status: "passed", evidence: ["unit_test:test/x.ts"] }],
      }),
    )
    const folded = found.find((event) => event.tool === "verification")
    expect(folded?.recorded).toBe(false)
    expect(folded?.status).toBe("passed")
  })

  test("an investigation record only appears when its findings exist", () => {
    const empty = events(input({ investigations: [{ taskID: "t2", signature: "s", findings: [] }] }))
    expect(empty.some((event) => event.type === "investigation_completed")).toBe(false)
    const found = events(input({ investigations: [{ taskID: "t2", signature: "s", findings: ["build failed"] }] }))
    expect(found.find((event) => event.type === "investigation_completed")?.recorded).toBe(false)
  })

  test("projecting a timeline mutates neither its input nor the workspace", () => {
    const before = JSON.stringify({ plan, tasks, evidence, timeline })
    events(input())
    expect(JSON.stringify({ plan, tasks, evidence, timeline })).toBe(before)
  })

  test("every event belongs to the plan's session and project", () => {
    expect(events(input()).every((event) => event.projectID === "proj-1" && event.sessionID === "ses-1")).toBe(true)
    expect(events(input()).every((event) => event.planID === "plan-1")).toBe(true)
  })
})

describe("replay navigation", () => {
  const all = events(input())

  test("first, next, previous and last move one boundary and clamp at the ends", () => {
    expect(windowOf(all, { direction: "first" }).window.selected).toBe(0)
    expect(windowOf(all, { cursor: all[2]!.id, direction: "next" }).window.selected).toBe(3)
    expect(windowOf(all, { cursor: all[2]!.id, direction: "previous" }).window.selected).toBe(1)
    expect(windowOf(all, { direction: "last" }).window.selected).toBe(4)
    expect(windowOf(all, { cursor: all[0]!.id, direction: "previous" }).window.selected).toBe(0)
    expect(windowOf(all, { cursor: all[4]!.id, direction: "next" }).window.selected).toBe(4)
  })

  test("a window is bounded and reports what surrounds it", () => {
    const result = windowOf(all, { cursor: all[4]!.id, direction: "jump", limit: 2 })
    expect(result.events.map((event) => event.sequence)).toEqual([3, 4])
    expect(result.window).toEqual({ start: 3, end: 5, total: 5, hasPrevious: true, hasNext: false, selected: 4 })
  })

  test("an unknown cursor falls back to the latest event instead of the first", () => {
    expect(windowOf(all, { cursor: "ev:missing" }).window.selected).toBe(4)
  })

  test("an empty history has an empty window and no neighbours", () => {
    expect(windowOf([])).toEqual({
      events: [],
      window: { start: 0, end: 0, total: 0, hasPrevious: false, hasNext: false },
    })
  })
})

describe("state comparison", () => {
  const all = events(input())

  test("compares the reconstructed state at two cursors", () => {
    const result = compare(all, "plan-1", all[1]!.id, all[4]!.id)
    const row = (metric: string) => result.rows.find((item) => item.metric === metric)
    expect(row("Task status")?.left).toContain("t1=running")
    expect(row("Task status")?.right).toContain("t2=failed")
    expect(row("Agent assignment")?.right).toContain("t1=builder")
    expect(row("Verification status")?.right).toContain("t2:failed")
    expect(row("Source revision")?.left).toBe("not recorded")
  })

  test("a frame folds only the events up to its cursor", () => {
    expect(frame(all, 0).tasks).toEqual({ t1: "running" })
    expect(frame(all, 4).tasks).toEqual({ t1: "completed", t2: "failed" })
    expect(frame(all, 4).errors).toEqual(["build failed"])
  })
})

describe("timeline integrity and lineage", () => {
  const all = events(input())

  test("a consistent history is not corrupt", () => {
    const result = integrity(all, { projectID: "proj-1", sessionID: "ses-1", planID: "plan-1" })
    expect(result.corrupt).toBe(false)
    expect(result.duplicateEvents).toEqual([])
    expect(result.schemaVersion).toBe(2)
  })

  test("a duplicated event ID makes the history corrupt", () => {
    const result = integrity([...all, all[2]!], { projectID: "proj-1", sessionID: "ses-1", planID: "plan-1" })
    expect(result.corrupt).toBe(true)
    expect(result.duplicateEvents).toEqual([all[2]!.id])
  })

  test("a row from another project, session or plan is rejected", () => {
    const foreign: Replay.Event[] = [{ ...all[0]!, projectID: "proj-2" }]
    const result = integrity(foreign, { projectID: "proj-1", sessionID: "ses-1", planID: "plan-1" })
    expect(result.corrupt).toBe(true)
    expect(result.issues.join(" ")).toContain("do not belong")
  })

  test("lineage links each attempt to the one before it", () => {
    const found = lineage({
      planID: "plan-1",
      attempts: [
        { attempt: 0, status: "completed", startedAt: 5 },
        { attempt: 1, status: "failed", startedAt: 9, checkpointID: "cp:plan-1:t2:1:task_failed" },
      ],
    })
    expect(found[0]?.parentExecutionID).toBeUndefined()
    expect(found[1]?.parentExecutionID).toBe("plan-1:a0")
    expect(found[1]?.checkpointID).toBe("cp:plan-1:t2:1:task_failed")
  })
})
