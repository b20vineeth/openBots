import { describe, expect, test } from "bun:test"
import { Agent } from "@openbots/core/agent"
import { Planner } from "@openbots/core/session/planner"
import { PlanProposal } from "@openbots/core/session/plan-proposal"
import { Effect, Result } from "effect"

const primary: Planner.Candidate = {
  id: Agent.ID.make("build"),
  mode: "primary",
  hidden: false,
  permissions: [],
}

const reviewer: Planner.Candidate = {
  id: Agent.ID.make("reviewer"),
  mode: "subagent",
  hidden: false,
  permissions: [],
}

const input = (request: string, overrides: Partial<Planner.Input> = {}): Planner.Input => ({
  request,
  sessionID: "ses_proposal",
  primary,
  agents: [reviewer],
  tools: ["read", "edit", "shell"],
  models: [],
  maxTasks: 6,
  delegation: true,
  ...overrides,
})

const employeeRequest =
  "Create a Spring Boot 3 Employee REST API on Java 17 with CRUD endpoints, add integration tests with MockMvc, and update the README."

describe("PlanProposal", () => {
  test("decodes a provider proposal and collapses its text", () => {
    const parsed = PlanProposal.parse(
      JSON.stringify({
        tasks: [
          { description: "  Create   the employee REST API ", type: "implementation" },
          { description: "Add MockMvc integration tests", type: "verification", dependsOn: [0] },
          { description: "Update the README", type: "documentation", acceptance: "The README lists the endpoints." },
        ],
      }),
    )

    expect(Result.isSuccess(parsed)).toBe(true)
    if (Result.isFailure(parsed)) return
    expect(parsed.success.map((task) => task.description)).toEqual([
      "Create the employee REST API",
      "Add MockMvc integration tests",
      "Update the README",
    ])
    expect(parsed.success[1]?.dependsOn).toEqual([0])
    expect(parsed.success[2]?.acceptance).toBe("The README lists the endpoints.")
  })

  test("accepts a fenced response and rejects prose or a wrong shape", () => {
    const fenced = PlanProposal.parse('```json\n{"tasks":[{"description":"Add tests","type":"verification"}]}\n```')
    expect(Result.isSuccess(fenced)).toBe(true)
    expect(Result.isFailure(PlanProposal.parse("Here is my plan: do the work."))).toBe(true)
    expect(Result.isFailure(PlanProposal.parse(JSON.stringify({ tasks: [{ description: 7 }] })))).toBe(true)
  })

  test("keeps dependency positions stable when an empty task is dropped", () => {
    const parsed = PlanProposal.parse(
      JSON.stringify({
        tasks: [
          { description: "   ", type: "other" },
          { description: "Create the employee REST API", type: "implementation" },
          { description: "Add integration tests", type: "verification", dependsOn: [1] },
        ],
      }),
    )

    expect(Result.isSuccess(parsed)).toBe(true)
    if (Result.isFailure(parsed)) return
    expect(parsed.success).toHaveLength(2)
    // Position 1 became 0; the dependency follows the task it named.
    expect(parsed.success[1]?.dependsOn).toEqual([0])
  })

  test("retries an unreadable response once and then reports the failure", async () => {
    let calls = 0
    const result = await Effect.runPromise(
      PlanProposal.propose({
        request: employeeRequest,
        maxTasks: 6,
        call: () => {
          calls += 1
          return Effect.succeed("not json")
        },
      }),
    )
    expect(Result.isFailure(result)).toBe(true)
    expect(calls).toBe(2)
  })
})

describe("Planner.proposal", () => {
  test("turns a model proposal into a validated, pending plan", () => {
    const analysis = Planner.proposal(input(employeeRequest), [
      { description: "Create the employee REST API", type: "implementation" },
      { description: "Add MockMvc integration tests", type: "verification", dependsOn: [0, 0, 9] },
      { description: "Update the README", type: "documentation" },
    ])

    expect(Result.isSuccess(analysis)).toBe(true)
    if (Result.isFailure(analysis)) return
    const tasks = analysis.success.plan.tasks
    expect(tasks).toHaveLength(3)
    expect(tasks.every((task) => task.status === "pending")).toBe(true)
    // A self reference, a duplicate and an out-of-range position are dropped, not validated away.
    expect(tasks[1]?.dependencies).toEqual([tasks[0]?.id])
    expect(tasks[0]?.dependencies).toEqual([])
    expect(analysis.success.delegatable).toBe(true)
    expect(tasks.map((task) => task.agent)).toEqual([
      Agent.ID.make("reviewer"),
      Agent.ID.make("reviewer"),
      Agent.ID.make("reviewer"),
    ])
  })

  test("rejects a proposal that is too large for the configured limit", () => {
    const analysis = Planner.proposal(input("do the work", { maxTasks: 1 }), [
      { description: "Create the employee REST API", type: "implementation" },
      { description: "Add integration tests", type: "verification" },
    ])
    expect(Result.isFailure(analysis)).toBe(true)
  })

  test("scopes plan identity to the conversation", () => {
    const tasks: Planner.Proposed[] = [
      { description: "Create the employee REST API", type: "implementation" },
      { description: "Add integration tests", type: "verification" },
    ]
    const left = Planner.proposal(input("the same request", { sessionID: "ses_left" }), tasks)
    const right = Planner.proposal(input("the same request", { sessionID: "ses_right" }), tasks)
    const repeat = Planner.proposal(input("the same request", { sessionID: "ses_left" }), tasks)

    expect(Result.isSuccess(left)).toBe(true)
    expect(Result.isSuccess(right)).toBe(true)
    expect(Result.isSuccess(repeat)).toBe(true)
    if (Result.isFailure(left) || Result.isFailure(right) || Result.isFailure(repeat)) return
    expect(left.success.plan.id).toBe(repeat.success.plan.id)
    expect(left.success.plan.id).not.toBe(right.success.plan.id)
  })

  test("keeps a single-task proposal on the deterministic no-plan path", () => {
    const analysis = Planner.proposal(input("Fix the login button."), [
      { description: "Fix the login button", type: "implementation" },
    ])
    expect(Result.isSuccess(analysis)).toBe(true)
    if (Result.isFailure(analysis)) return
    expect(analysis.success.plan.tasks).toHaveLength(1)
  })
})
