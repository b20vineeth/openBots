import { describe, expect, test } from "bun:test"
import { Agent } from "@openbots/schema/agent"
import { Model } from "@openbots/schema/model"
import { Provider } from "@openbots/schema/provider"
import { Permission } from "@openbots/core/permission"
import { Planner } from "@openbots/core/session/planner"
import { Result } from "effect"

const allow: Permission.Ruleset = [{ action: "*", resource: "*", effect: "allow" }]
const readOnly: Permission.Ruleset = [
  { action: "*", resource: "*", effect: "deny" },
  { action: "read", resource: "*", effect: "allow" },
  { action: "grep", resource: "*", effect: "allow" },
  { action: "glob", resource: "*", effect: "allow" },
]
const deny = (action: string, resource = "*"): Permission.Ruleset[number] => ({ action, resource, effect: "deny" })

const candidate = (
  id: string,
  mode: Planner.Candidate["mode"],
  permissions: Permission.Ruleset = allow,
  model?: Model.Ref,
): Planner.Candidate => ({ id: Agent.ID.make(id), mode, hidden: false, permissions, model })

const build = candidate("build", "primary")
const general = candidate("general", "subagent")
const explore = candidate("explore", "subagent", readOnly)

const input = (request: string, overrides: Partial<Planner.Input> = {}): Planner.Input => ({
  request,
  primary: build,
  agents: [build, general, explore],
  tools: ["read", "grep", "glob", "edit", "write", "shell"],
  models: [{ providerID: "provider", id: "model" }],
  maxTasks: 6,
  delegation: true,
  ...overrides,
})

function plan(request: string, overrides: Partial<Planner.Input> = {}) {
  const result = Planner.analyze(input(request, overrides))
  if (Result.isFailure(result)) throw new Error(`unexpected planning failure: ${result.failure._tag}`)
  return result.success
}

function failure(request: string, overrides: Partial<Planner.Input> = {}) {
  const result = Planner.analyze(input(request, overrides))
  if (Result.isSuccess(result)) throw new Error("expected planning to fail")
  return result.failure
}

const types = (analysis: Planner.Analysis) => analysis.plan.tasks.map((task) => task.type)
const assigned = (analysis: Planner.Analysis) => analysis.plan.tasks.map((task) => String(task.agent))
const dependencies = (analysis: Planner.Analysis) =>
  analysis.plan.tasks.map((task) => task.dependencies.map(String))

describe("Planner.analyze", () => {
  test("keeps a single-task request on one agent", () => {
    const analysis = plan("Fix the login button styling.")

    expect(analysis.plan.tasks).toHaveLength(1)
    expect(analysis.plan.tasks[0]).toMatchObject({
      id: "task-1",
      description: "Fix the login button styling",
      type: "implementation",
      status: "pending",
      access: "write",
    })
    expect(assigned(analysis)).toEqual(["build"])
    expect(dependencies(analysis)).toEqual([[]])
    expect(analysis.independent.map(String)).toEqual(["task-1"])
    expect(analysis.delegatable).toBe(false)
  })

  test("keeps the Git lifecycle steps in a multi-step delivery request", () => {
    const analysis = plan(
      "Analyze the latest main, fix the Settings bug, run tests, commit, push and merge.",
      { maxTasks: 12 },
    )

    expect(analysis.plan.tasks.map((task) => task.description)).toEqual([
      "Analyze the latest main",
      "Fix the Settings bug",
      "Run tests",
      "Commit",
      "Push",
      "Merge",
    ])
    expect(types(analysis)).toEqual([
      "investigation",
      "implementation",
      "verification",
      "implementation",
      "implementation",
      "implementation",
    ])
    // Tests follow the fix; each Git step follows the work immediately before it.
    expect(dependencies(analysis)[2]).toEqual(["task-2"])
    expect(dependencies(analysis)[3]).toEqual(["task-3"])
    expect(dependencies(analysis)[4]).toEqual(["task-4"])
    expect(dependencies(analysis)[5]).toEqual(["task-5"])
  })

  test("splits a request into independent tasks matched to capable agents", () => {
    const analysis = plan(
      "Investigate authentication security, fix the settings UI, analyze database performance, and review unit tests.",
    )

    expect(analysis.plan.tasks.map((task) => task.description)).toEqual([
      "Investigate authentication security",
      "Fix the settings UI",
      "Analyze database performance",
      "Review unit tests",
    ])
    expect(types(analysis)).toEqual(["investigation", "implementation", "investigation", "review"])
    // Exploration fits the read-only agent; the edit is the only work that needs the general agent.
    expect(assigned(analysis)).toEqual(["explore", "general", "explore", "explore"])
    expect(dependencies(analysis)).toEqual([[], [], [], []])
    expect(analysis.independent.map(String)).toEqual(["task-1", "task-2", "task-3", "task-4"])
    expect(analysis.delegatable).toBe(true)
  })

  test("routes each task to the specialist that owns its kind of work", () => {
    const specialists = [
      "coding",
      "testing",
      "code-review",
      "debugging",
      "security",
      "devops",
      "database",
      "browser-automation",
      "document-excel",
      "business-analyst",
      "research",
      "verification",
    ].map((id) => candidate(id, "all"))
    const analysis = plan(
      "Implement a Spring Boot API, investigate a Java exception, analyze a SQL query, review the code changes, run the automated tests, create an Excel report, and verify the fix independently.",
      { agents: [build, ...specialists], maxTasks: 12 },
    )

    expect(types(analysis)).toEqual([
      "implementation",
      "investigation",
      "investigation",
      "review",
      "verification",
      "implementation",
      "verification",
    ])
    expect(assigned(analysis)).toEqual([
      "coding",
      "debugging",
      "database",
      "code-review",
      "testing",
      "document-excel",
      "verification",
    ])
  })

  test("reads one verb over a list of objects as independent work on each", () => {
    const analysis = plan("Analyze authentication security, database performance, UI architecture, and unit test coverage.")

    expect(analysis.plan.tasks.map((task) => task.description)).toEqual([
      "Analyze authentication security",
      "Analyze database performance",
      "Analyze UI architecture",
      "Analyze unit test coverage",
    ])
    expect(types(analysis)).toEqual(["investigation", "investigation", "investigation", "investigation"])
    // Four separate subjects share no work, so nothing waits for anything else.
    expect(dependencies(analysis)).toEqual([[], [], [], []])
    expect(analysis.independent.map(String)).toEqual(["task-1", "task-2", "task-3", "task-4"])
  })

  test("keeps a comma that only continues the clause inside its task", () => {
    const analysis = plan("Analyze the authentication flow, which the cookie code touches.")

    expect(analysis.plan.tasks.map((task) => task.description)).toEqual([
      "Analyze the authentication flow, which the cookie code touches",
    ])
  })

  test("carries an unnamed subject forward as a dependency chain", () => {
    const analysis = plan("Investigate an authentication defect, implement the fix, and run tests.")

    expect(types(analysis)).toEqual(["investigation", "implementation", "verification"])
    // The fix refers to the investigation, and the tests to the fix; neither names its subject.
    expect(dependencies(analysis)).toEqual([[], ["task-1"], ["task-2"]])
    expect(analysis.independent.map(String)).toEqual(["task-1"])
  })

  test("orders work on one subject by investigation, implementation, then verification", () => {
    const analysis = plan(
      "Analyze authentication code. Implement the authentication fix. Run the authentication tests.",
    )

    expect(dependencies(analysis)).toEqual([[], ["task-1"], ["task-1", "task-2"]])
    expect(analysis.independent.map(String)).toEqual(["task-1"])
  })

  test("does not block independent tasks in a mixed plan", () => {
    const analysis = plan(
      "Analyze authentication code. Implement the authentication fix. Document the settings page.",
    )

    expect(dependencies(analysis)).toEqual([[], ["task-1"], []])
    expect(analysis.independent.map(String)).toEqual(["task-1", "task-3"])
  })

  test("keeps both tasks on the primary agent when no subagent may edit", () => {
    const analysis = plan("Fix the settings UI and update the billing copy.", { agents: [build, explore] })

    expect(assigned(analysis)).toEqual(["build", "build"])
    expect(analysis.delegatable).toBe(false)
  })

  test("honors a project policy that denies delegating to an agent", () => {
    const restricted = candidate("build", "primary", [...allow, deny("subagent", "general")])
    const analysis = plan("Fix the settings UI and update the billing copy.", {
      primary: restricted,
      agents: [restricted, general, explore],
    })

    expect(assigned(analysis)).toEqual(["build", "build"])
  })

  test("selects agents without regard to which provider serves their model", () => {
    const alpha = candidate(
      "alpha",
      "subagent",
      allow,
      Model.Ref.make({ providerID: Provider.ID.make("alpha"), id: Model.ID.make("alpha-model") }),
    )
    const beta = candidate(
      "beta",
      "subagent",
      allow,
      Model.Ref.make({ providerID: Provider.ID.make("beta"), id: Model.ID.make("beta-model") }),
    )
    // Only alpha's provider has a model configured, so only alpha can take the work.
    const only = plan("Investigate authentication security and analyze database performance.", {
      agents: [build, alpha, beta],
      models: [{ providerID: "alpha", id: "alpha-model" }],
    })
    expect(assigned(only)).toEqual(["alpha", "alpha"])

    // With both configured, a denial on alpha alone moves the work to beta.
    const denied = candidate("alpha", "subagent", [...readOnly, deny("grep")], alpha.model)
    const moved = plan("Investigate authentication security and analyze database performance.", {
      agents: [build, denied, beta],
      models: [
        { providerID: "alpha", id: "alpha-model" },
        { providerID: "beta", id: "beta-model" },
      ],
    })
    expect(assigned(moved)).toEqual(["beta", "beta"])
  })

  test("plans for an agent without a configured model", () => {
    const analysis = plan("Investigate authentication security and analyze database performance.", { models: [] })

    expect(assigned(analysis)).toEqual(["explore", "explore"])
  })

  test("leaves every task with the current agent when subagents are disabled", () => {
    const analysis = plan("Investigate authentication security and analyze database performance.", {
      delegation: false,
    })

    expect(analysis.plan.tasks).toHaveLength(2)
    expect(assigned(analysis)).toEqual(["build", "build"])
    expect(analysis.delegatable).toBe(false)
  })

  test("does not plan for a request that asks for no work", () => {
    expect(failure("Why is the login page slow?")).toEqual({
      _tag: "EmptyRequest",
      request: "Why is the login page slow?",
    })
    expect(failure("")._tag).toBe("EmptyRequest")
  })

  test("rejects a request that needs more tasks than the configured limit", () => {
    const request =
      "Fix the alpha module. Fix the beta module. Fix the gamma module. Fix the delta module. Fix the epsilon module."
    expect(failure(request, { maxTasks: 4 })).toEqual({ _tag: "TooManyTasks", count: 5, limit: 4 })
  })

  test("fails when no agent may take a task", () => {
    const limited = candidate("build", "primary", readOnly)
    expect(
      failure("Fix the settings UI and update the billing copy.", { primary: limited, agents: [limited, explore] }),
    ).toMatchObject({ _tag: "Unassignable", task: "task-1" })
  })

  test("scopes identical requests to their owning Session", () => {
    const first = plan("Create a payment API and add integration tests.", { sessionID: "ses_first" })
    const second = plan("Create a payment API and add integration tests.", { sessionID: "ses_second" })

    expect(first.plan.id).not.toBe(second.plan.id)
    expect(first.plan.tasks[0]!.id).not.toBe(second.plan.tasks[0]!.id)
  })

  test("renders a proposal that starts nothing", () => {
    const text = Planner.render(
      plan("Investigate authentication security, fix the settings UI, analyze database performance, and review unit tests."),
    )

    expect(text).toContain("<task-plan")
    expect(text).toContain("It is analysis only: it does not authorize any action")
    expect(text).toContain("task-4 [review] Review unit tests")
    expect(text).toContain("do not add work they did not ask for")
  })
})
