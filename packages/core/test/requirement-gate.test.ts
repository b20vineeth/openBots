import { describe, expect, it } from "bun:test"
import { Requirement } from "@openbots/schema/requirement"
import { SessionID } from "@openbots/schema/session-id"
import { ProjectV2 } from "@openbots/schema/project-v2"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import { RequirementGate } from "../src/requirement-gate.js"

const projectA = ProjectV2.ID.make("prj_a")
const projectB = ProjectV2.ID.make("prj_b")

const specification = (overrides: Partial<Requirement.AnalysisOutput> = {}): Requirement.AnalysisOutput => ({
  objective: "Create a payment API",
  classification: "clear",
  functional: [{ id: "FR-1", statement: "Create a payment API", origin: "explicit" }],
  nonfunctional: [],
  constraints: [],
  assumptions: [],
  criteria: [
    { id: "AC-1", requirementID: "FR-1", given: "a valid request", when: "the endpoint is called", then: "a payment is created" },
  ],
  questions: [],
  conflicts: [],
  outOfScope: [],
  ...overrides,
})

const question = (id: string, essential = true): Requirement.Prompt => ({
  id,
  text: "Which payment provider should the API use?",
  reason: "The provider decides the integration",
  choices: [],
  essential,
  affects: ["FR-1"],
})

const build = (input: {
  output?: Requirement.AnalysisOutput
  projectID?: typeof projectA
  sessionID?: ReturnType<typeof SessionID.create>
} = {}) => {
  const sessionID = input.sessionID ?? SessionID.create()
  const outcome = RequirementGate.start({ version: 1, specs: [] }, {
    request: "Create a payment API",
    sessionID,
    ...(input.projectID === undefined ? {} : { projectID: input.projectID }),
    output: input.output ?? specification(),
  })
  if (!outcome.ok) throw new Error("start failed")
  return { ...outcome.value, sessionID }
}

const task = (id: string): TaskPlan.Task => ({
  id: TaskPlan.TaskID.make(id),
  description: id,
  objective: `${id} objective`,
  type: "implementation",
  agent: Agent.ID.make("build"),
  capabilities: [],
  dependencies: [],
  expectedOutput: "the change",
  status: "pending",
  access: "write",
})

describe("RequirementGate", () => {
  it("admits a specification that is structurally complete", () => {
    const { spec, view } = build()

    expect(RequirementGate.gate(spec).allowed).toBe(true)
    expect(view.executable).toBe(true)
    expect(view.readiness).toBe("READY")
  })

  it("withholds planning while an essential question is open", () => {
    const { spec, view } = build({ output: specification({ questions: [question("q1")] }) })
    const decision = RequirementGate.gate(spec)

    expect(decision.allowed).toBe(false)
    expect(decision.readiness).toBe("CLARIFICATION_REQUIRED")
    expect(decision.message).toContain("Clarification is required")
    expect(view.state).toBe("awaiting_user")
    expect(view.executable).toBe(false)
  })

  it("admits the request once the essential decision is answered", () => {
    const { document, spec, sessionID } = build({ output: specification({ questions: [question("q1")] }) })

    const answered = RequirementGate.respond(document, {
      specID: spec.id,
      sessionID,
      expectedVersion: 1,
      answers: [{ questionID: "q1", values: ["Stripe"], skipped: false, answeredAt: Date.now() }],
    })

    expect(answered.ok).toBe(true)
    if (!answered.ok) return
    expect(answered.value.view.executable).toBe(true)
    expect(answered.value.exhausted).toBe(false)
    expect(answered.value.view.decisions).toHaveLength(1)
    expect(answered.value.spec.originalRequest).toBe("Create a payment API")
  })

  it("refuses a stale answer instead of overwriting a newer version", () => {
    const { document, spec, sessionID } = build({ output: specification({ questions: [question("q1")] }) })
    const first = RequirementGate.respond(document, {
      specID: spec.id,
      sessionID,
      expectedVersion: 1,
      answers: [{ questionID: "q1", values: ["Stripe"], skipped: false, answeredAt: 1 }],
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const second = RequirementGate.respond(first.value.document, {
      specID: spec.id,
      sessionID,
      expectedVersion: 1,
      answers: [{ questionID: "q1", values: ["PayPal"], skipped: false, answeredAt: 2 }],
    })

    expect(second.ok).toBe(false)
    if (second.ok) return
    expect(second.field).toBe("version")
  })

  it("refuses an answer from another conversation", () => {
    const { document, spec } = build({ output: specification({ questions: [question("q1")] }) })
    const outcome = RequirementGate.respond(document, {
      specID: spec.id,
      sessionID: SessionID.create(),
      expectedVersion: 1,
      answers: [{ questionID: "q1", values: ["Stripe"], skipped: false, answeredAt: 1 }],
    })

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.field).toBe("sessionID")
  })

  it("refuses an answer from another project", () => {
    const { document, spec, sessionID } = build({
      projectID: projectA,
      output: specification({ questions: [question("q1")] }),
    })

    for (const projectID of [projectB, undefined]) {
      const outcome = RequirementGate.respond(document, {
        specID: spec.id,
        sessionID,
        ...(projectID === undefined ? {} : { projectID }),
        expectedVersion: 1,
        answers: [{ questionID: "q1", values: ["Stripe"], skipped: false, answeredAt: 1 }],
      })
      expect(outcome.ok).toBe(false)
      if (outcome.ok) return
      expect(outcome.field).toBe("projectID")
    }
  })

  it("keeps the questions readable after a cancellation and stops admitting the request", () => {
    const { document, spec, sessionID } = build({ output: specification({ questions: [question("q1")] }) })

    const cancelled = RequirementGate.cancel(document, { specID: spec.id, sessionID })
    expect(cancelled.ok).toBe(true)
    if (!cancelled.ok) return

    expect(cancelled.value.view.state).toBe("cancelled")
    expect(cancelled.value.view.questions).toHaveLength(1)
    expect(cancelled.value.spec.versions).toHaveLength(2)
    expect(RequirementGate.gate(cancelled.value.spec).allowed).toBe(false)
    expect(cancelled.value.view.executable).toBe(false)
  })

  it("requires clarification for contradictory constraints", () => {
    const { spec } = build({
      output: specification({
        constraints: [
          { kind: "read_only", statement: "Analysis only" },
          { kind: "modifies_files", statement: "Fix the defect" },
        ],
      }),
    })

    expect(RequirementGate.gate(spec).readiness).toBe("CLARIFICATION_REQUIRED")
  })

  it("blocks an unconfirmed high-risk assumption", () => {
    const { spec } = build({
      output: specification({
        assumptions: [
          {
            id: "A-1",
            description: "Production writes are allowed",
            source: "unverified",
            affected: ["FR-1"],
            risk: "high",
            validated: false,
          },
        ],
      }),
    })

    expect(RequirementGate.gate(spec).readiness).toBe("BLOCKED")
    expect(RequirementGate.gate(spec).message).toContain("blocked")
  })

  it("reports an exhausted clarification instead of asking again forever", () => {
    const { spec } = build({ output: specification({ questions: [question("q1")] }) })
    const atLimit = {
      ...spec,
      versions: spec.versions.map((version) => ({ ...version, round: RequirementGate.MAX_ROUNDS })),
    }

    const decision = RequirementGate.gate(atLimit)
    expect(decision.allowed).toBe(false)
    expect(decision.message).toContain(`after ${RequirementGate.MAX_ROUNDS} clarification rounds`)
  })

  it("marks criteria stale and invalidates the requirement scope on revision", () => {
    const { document, spec, sessionID } = build()
    const before = RequirementGate.current(spec)

    const revised = RequirementGate.edit(document, {
      specID: spec.id,
      sessionID,
      expectedVersion: 1,
      functional: [{ id: "FR-1", statement: "Create or update a payment API", origin: "explicit" }],
    })
    expect(revised.ok).toBe(true)
    if (!revised.ok) return

    expect(revised.value.scopeChanged).toBe(true)
    expect(revised.value.view.executable).toBe(false)
    expect(RequirementGate.affected(before, RequirementGate.current(revised.value.spec))).toEqual(["FR-1"])
  })

  it("traces an admitted requirement to the generated tasks and refuses an unready one", () => {
    const ready = build()
    const plan: TaskPlan.Plan = { id: TaskPlan.ID.make("plan_1"), request: "Create a payment API", tasks: [task("task-1")] }

    const trace = RequirementGate.link(ready.document, { specID: ready.spec.id, plan })
    expect(trace.ok).toBe(true)
    if (!trace.ok) return
    expect(trace.value.links).toEqual([{ requirementID: "FR-1", criterionIDs: ["AC-1"], taskIDs: ["task-1"] }])
    expect(JSON.stringify(trace.value)).not.toContain("permission")

    const waiting = build({ output: specification({ questions: [question("q1")] }) })
    expect(RequirementGate.link(waiting.document, { specID: waiting.spec.id, plan }).ok).toBe(false)
  })

  it("names the pending tasks a requirement revision invalidated", () => {
    const { document, spec } = build({
      output: specification({
        functional: [
          { id: "FR-1", statement: "Create a payment API", origin: "explicit" },
          { id: "FR-2", statement: "Record settled payments", origin: "explicit" },
        ],
        criteria: [
          { id: "AC-1", requirementID: "FR-1", given: "a request", when: "it is called", then: "a payment is created" },
          { id: "AC-2", requirementID: "FR-2", given: "a payment", when: "it settles", then: "a record exists" },
        ],
      }),
    })
    const plan: TaskPlan.Plan = {
      id: TaskPlan.ID.make("plan_1"),
      request: "Create a payment API",
      tasks: [task("task-1"), { ...task("task-2"), status: "completed" }],
    }
    const trace = RequirementGate.link(document, { specID: spec.id, plan })
    expect(trace.ok).toBe(true)
    if (!trace.ok) return

    // A plan built from an older requirement version is entirely stale among its pending tasks.
    expect(RequirementGate.invalidated(trace.value, plan, { ...RequirementGate.current(spec), version: 2 }, [])).toEqual([
      TaskPlan.TaskID.make("task-1"),
    ])
    // A changed requirement invalidates only its own pending task.
    expect(RequirementGate.invalidated(trace.value, plan, RequirementGate.current(spec), ["FR-1"])).toEqual([
      TaskPlan.TaskID.make("task-1"),
    ])
    // A finished task is reported, never invalidated.
    expect(RequirementGate.invalidated(trace.value, plan, RequirementGate.current(spec), ["FR-2"])).toEqual([])
  })

  it("produces a review surface without any permission or approval field", () => {
    const { view } = build({ output: specification({ questions: [question("q1")] }) })
    const serialized = JSON.stringify(view)

    expect(serialized).not.toContain("permission")
    expect(serialized).not.toContain("approval")
    expect(view.questions[0].affects).toEqual(["FR-1"])
  })
})
