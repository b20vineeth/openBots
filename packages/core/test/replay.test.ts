import { describe, expect, test } from "bun:test"
import {
  changedPaths,
  checkpoints,
  classify,
  compare,
  fingerprint,
  nextAttempt,
  preview,
  type TaskState,
  type TimelineEntry,
} from "../src/session/replay.js"

const plan = { id: "plan-1", tasks: ["t1", "t2"] }
const tasks: readonly TaskState[] = [
  { taskID: "t1", status: "completed", attempt: 1, agent: "builder" },
  { taskID: "t2", status: "failed", attempt: 1, agent: "builder" },
]
const base = fingerprint({ head: "abc123", branch: "main", dirty: false, paths: [] })
const input = {
  sessionID: "ses-1",
  projectID: "proj-1",
  plan,
  tasks,
  fingerprint: base,
  evidence: [
    { planID: "plan-1", taskID: "t1", attempt: 1, type: "file_changed", reference: "src/a.ts", status: "verified", timeCreated: 1 },
  ],
}

describe("execution checkpoints", () => {
  test("records one ordered checkpoint per task state", () => {
    const found = checkpoints(input)
    expect(found.map((item) => item.id)).toEqual([
      "cp:plan-1:t1:1:task_completed",
      "cp:plan-1:t2:1:task_failed",
    ])
    expect(found[0]?.sequence).toBe(0)
    expect(found[0]?.evidence).toEqual(["file_changed:src/a.ts"])
  })

  test("checkpoint IDs are stable for the same records", () => {
    expect(checkpoints(input).map((item) => item.id)).toEqual(checkpoints(input).map((item) => item.id))
  })

  test("timeline entries become approval and retry checkpoints", () => {
    const timeline: readonly TimelineEntry[] = [
      { id: "e1", taskID: "t2", attempt: 1, kind: "control", at: 5, initiator: "user" },
    ]
    const found = checkpoints({ ...input, timeline })
    expect(found.some((item) => item.kind === "approval")).toBe(true)
  })
})

describe("workspace fingerprint and eligibility", () => {
  test("fingerprints are deterministic and ignore path order", () => {
    expect(fingerprint({ head: "a", branch: "main", dirty: true, paths: ["b", "a"] }).digest).toBe(
      fingerprint({ head: "a", branch: "main", dirty: true, paths: ["a", "b"] }).digest,
    )
  })

  test("changed paths compare both directions", () => {
    const recorded = fingerprint({ head: "a", branch: "main", dirty: false, paths: ["x"] })
    const current = fingerprint({ head: "a", branch: "main", dirty: false, paths: ["y"] })
    expect(changedPaths(recorded, current)).toEqual(["x", "y"])
  })

  test("a matching workspace with no external action is restart eligible", () => {
    const found = checkpoints(input)
    expect(classify(found[0]!, base).eligibility).toBe("restart_eligible")
  })

  test("a changed workspace blocks restart with the mismatch named", () => {
    const changed = fingerprint({ head: "def456", branch: "main", dirty: true, paths: ["src/a.ts"] })
    const found = checkpoints(input)
    const decision = classify(found[0]!, changed)
    expect(decision.eligibility).toBe("workspace_mismatch")
    expect(decision.reason).toContain("src/a.ts")
  })

  test("an external action requires a new approval", () => {
    const withPush = checkpoints({
      ...input,
      evidence: [
        ...input.evidence,
        { planID: "plan-1", taskID: "t1", attempt: 1, type: "git_push", reference: "origin/main", status: "recorded", timeCreated: 2 },
      ],
    })
    expect(classify(withPush[0]!, base).eligibility).toBe("requires_approval")
  })

  test("a running attempt is unsupported and a stopped one is blocked", () => {
    const running = checkpoints({ ...input, tasks: [{ taskID: "t1", status: "running", attempt: 1 }] })
    expect(classify(running[0]!, base).eligibility).toBe("unsupported")
    const stopped = checkpoints({ ...input, tasks: [{ taskID: "t1", status: "cancelled", attempt: 1 }] })
    expect(classify(stopped[0]!, base).eligibility).toBe("blocked")
  })

  test("a checkpoint without a fingerprint is unverified, never automatically eligible", () => {
    const bare = checkpoints({ ...input, fingerprint: undefined })
    expect(classify(bare[0]!).eligibility).toBe("external_state_unverified")
  })

  test("the preview preserves completed work and counts the rest", () => {
    const found = checkpoints(input)
    const result = preview({ checkpoint: found[0]!, plan, tasks, current: base })
    expect(result.completedTasks).toBe(1)
    expect(result.rerunTasks).toBe(1)
    expect(result.eligibility).toBe("restart_eligible")
  })
})

describe("new attempts and comparison", () => {
  test("a restart gets the next attempt without touching prior attempts", () => {
    const checkpoint = checkpoints(input)[0]!
    const next = nextAttempt({
      planID: "plan-1",
      taskID: "t2",
      checkpoint,
      attempts: [
        { taskID: "t2", attempt: 1 },
        { taskID: "t1", attempt: 1 },
      ],
    })
    expect(next.attempt).toBe(2)
    expect(next.correlationID).toBe("plan-1:t2:2")
  })

  test("comparison reports recorded attempt facts only", () => {
    const result = compare({
      planID: "plan-1",
      left: 1,
      right: 2,
      tasks,
      attempts: [
        { taskID: "t1", attempt: 1, status: "completed" },
        { taskID: "t2", attempt: 1, status: "failed", error: "build failed" },
        { taskID: "t2", attempt: 2, status: "completed" },
      ],
      evidence: [
        { planID: "plan-1", taskID: "t1", attempt: 1, type: "file_changed", reference: "a", status: "verified", timeCreated: 1 },
        { planID: "plan-1", taskID: "t2", attempt: 2, type: "file_changed", reference: "b", status: "verified", timeCreated: 2 },
        { planID: "plan-1", taskID: "t2", attempt: 2, type: "unit_test", reference: "t", status: "verified", timeCreated: 3 },
      ],
    })
    const row = (metric: string) => result.rows.find((item) => item.metric === metric)
    expect(row("Failed tasks")).toEqual({ metric: "Failed tasks", left: "1", right: "0" })
    expect(row("Files changed")).toEqual({ metric: "Files changed", left: "1", right: "1" })
    expect(row("Failing tasks")?.left).toContain("t2")
  })
})
