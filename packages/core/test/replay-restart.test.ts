import { describe, expect, test } from "bun:test"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { Replay } from "@openbots/schema/replay"
import { restartIntent } from "../src/session/replay.js"

const planID = TaskPlan.ID.make("plan_restart")

const checkpoint = (overrides: Partial<Replay.Checkpoint> = {}): Replay.Checkpoint => ({
  schemaVersion: 2,
  id: "cp:plan_restart:t2:1:task_failed",
  sessionID: "ses-1",
  projectID: "proj-1",
  planID,
  taskID: TaskPlan.TaskID.make("t2"),
  attempt: 1,
  sequence: 1,
  kind: "task_failed",
  status: "failed",
  at: 10,
  evidence: [],
  toolRefs: [],
  external: [],
  ...overrides,
})

const preview = (overrides: Partial<Replay.Preview> = {}): Replay.Preview => ({
  checkpointID: checkpoint().id,
  eligibility: "restart_eligible",
  reason: "The checkpoint has a matching workspace and no recorded external mutation.",
  completedTasks: 1,
  rerunTasks: 1,
  externalActions: 0,
  mismatch: [],
  ...overrides,
})

describe("restart intent", () => {
  test("an eligible failed attempt names its task", () => {
    const intent = restartIntent({ preview: preview(), checkpoint: checkpoint() })
    expect(intent.ok).toBe(true)
    expect(intent.taskID).toBe("t2")
    expect(intent.needsApproval).toBe(false)
  })

  test("an external action needs explicit approval before it can run", () => {
    const approval = preview({ eligibility: "requires_approval", externalActions: 1 })
    expect(restartIntent({ preview: approval, checkpoint: checkpoint() }).needsApproval).toBe(true)
    expect(restartIntent({ preview: approval, checkpoint: checkpoint() }).ok).toBe(false)
    expect(restartIntent({ preview: approval, checkpoint: checkpoint(), approve: true }).ok).toBe(true)
  })

  test("a changed workspace or an unverified checkpoint never restarts", () => {
    expect(
      restartIntent({ preview: preview({ eligibility: "workspace_mismatch" }), checkpoint: checkpoint() }).ok,
    ).toBe(false)
    expect(
      restartIntent({ preview: preview({ eligibility: "external_state_unverified" }), checkpoint: checkpoint() }).ok,
    ).toBe(false)
    expect(restartIntent({ preview: preview({ eligibility: "blocked" }), checkpoint: checkpoint() }).ok).toBe(false)
  })

  test("a completed attempt is not retried through the failed-attempt control", () => {
    const intent = restartIntent({
      preview: preview(),
      checkpoint: checkpoint({ status: "completed", kind: "task_completed" }),
    })
    expect(intent.ok).toBe(false)
    expect(intent.reason).toContain("failed or interrupted")
  })

  test("a checkpoint without a task cannot start an attempt", () => {
    const intent = restartIntent({
      preview: preview({ eligibility: "restart_eligible" }),
      checkpoint: checkpoint({ taskID: undefined }),
    })
    expect(intent.ok).toBe(false)
    expect(intent.reason).toContain("does not name a task")
  })
})
