import { describe, expect, test } from "bun:test"
import { Planner } from "@openbots/core/session/planner"
import { Agent } from "@openbots/schema/agent"
import { Result } from "effect"

const agent = (id: string, mode: "primary" | "subagent"): Planner.Candidate => ({
  id: Agent.ID.make(id),
  mode,
  hidden: false,
  permissions: [{ action: "*", resource: "*", effect: "allow" }],
})

const analyze = (request: string, tools: readonly string[], delegation = false) =>
  Planner.analyze({
    request,
    primary: agent("build", "primary"),
    agents: [agent("build", "primary"), agent("review", "subagent")],
    tools,
    models: [],
    maxTasks: 6,
    delegation,
  })

describe("planner acceptance", () => {
  test("every task states what makes it verifiably done", () => {
    const analysis = analyze("Implement the auth flow and then run the tests", ["read", "edit", "shell"])

    expect(Result.isSuccess(analysis)).toBe(true)
    if (Result.isFailure(analysis)) return
    expect(analysis.success.plan.tasks.length).toBeGreaterThan(1)
    for (const task of analysis.success.plan.tasks) expect(task.acceptance?.length ?? 0).toBeGreaterThan(0)
    // The verification task follows the implementation it checks, not the reverse.
    const verify = analysis.success.plan.tasks.find((task) => task.type === "verification")
    if (verify === undefined) return
    const implement = analysis.success.plan.tasks.find((task) => task.type === "implementation")
    if (implement === undefined) return
    expect(verify.dependencies).toContain(implement.id)
  })

  test("reports a capability the location cannot provide instead of inventing it", () => {
    const analysis = analyze("Implement the endpoint and run the tests", [])

    expect(Result.isSuccess(analysis)).toBe(true)
    if (Result.isFailure(analysis)) return
    const missing = analysis.success.missing.map((item) => item.capability)
    expect(missing).toContain("edit")
    expect(missing).toContain("shell")
    // The missing prerequisite is visible to the model and the user.
    expect(Planner.render(analysis.success)).toContain("Missing capabilities")
  })

  test("no capability is reported missing when the tools exist", () => {
    const analysis = analyze("Implement the endpoint and run the tests", ["read", "edit", "shell"])

    expect(Result.isSuccess(analysis)).toBe(true)
    if (Result.isFailure(analysis)) return
    expect(analysis.success.missing).toEqual([])
    expect(Planner.render(analysis.success)).not.toContain("Missing capabilities")
  })
})
