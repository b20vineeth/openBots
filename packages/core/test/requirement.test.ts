import { describe, expect, it } from "bun:test"
import { Requirement } from "@openbots/schema/requirement"
import { SessionID } from "@openbots/schema/session-id"
import { ProjectV2 } from "@openbots/schema/project-v2"
import * as Store from "../src/requirement"

const projectA = ProjectV2.ID.make("prj_a")
const projectB = ProjectV2.ID.make("prj_b")

const requirement = (id: string, statement: string, origin: Requirement.Origin = "explicit"): Requirement.Functional => ({
  id,
  statement,
  origin,
})

const criterion = (id: string, requirementID: string): Requirement.Criterion => ({
  id,
  requirementID,
  given: "a valid request",
  when: "the endpoint is called",
  then: "the result is returned",
})

const question = (id: string, essential = true): Requirement.Prompt => ({
  id,
  text: `Question ${id}?`,
  reason: "A decision is needed",
  choices: [],
  essential,
  affects: [],
})

const build = (input: Partial<Requirement.CreateInput> = {}) => {
  const outcome = Store.create(Store.empty, {
    originalRequest: "Create a payment API",
    sessionID: SessionID.create(),
    objective: "Create a payment API",
    ...input,
  })
  if (!outcome.ok) throw new Error("create failed")
  return outcome.value
}

const version = (input: Parameters<typeof Store.create>[1] extends never ? never : Partial<Requirement.CreateInput>) => {
  const { spec } = build(input)
  return Store.current(spec)
}

describe("Requirement", () => {
  it("treats a complete specification as ready", () => {
    const assessment = Store.assess(
      version({
        functional: [requirement("FR-1", "Create a customer")],
        criteria: [criterion("AC-1", "FR-1")],
      }),
    )

    expect(assessment.readiness).toBe("READY")
    expect(assessment.reasons).toEqual([])
  })

  it("blocks a request with no objective", () => {
    const assessment = Store.assess(version({ objective: "   " }))

    expect(assessment.readiness).toBe("BLOCKED")
    expect(assessment.reasons[0].kind).toBe("objective")
  })

  it("requires clarification while an essential question is open and ignores an optional one", () => {
    const essential = Store.assess(version({ openQuestions: [question("q1")] }))
    expect(essential.readiness).toBe("CLARIFICATION_REQUIRED")
    expect(essential.reasons.map((reason) => reason.kind)).toContain("question")

    const optional = Store.assess(
      version({
        functional: [requirement("FR-1", "Create a customer")],
        criteria: [criterion("AC-1", "FR-1")],
        openQuestions: [question("q1", false)],
      }),
    )
    expect(optional.readiness).toBe("READY")
  })

  it("detects structural contradictions instead of wording", () => {
    const readOnly = Store.assess(
      version({
        objective: "Analyze the code",
        constraints: [
          { kind: "read_only", statement: "Analysis only" },
          { kind: "modifies_files", statement: "Fix the defect" },
        ],
      }),
    )
    expect(readOnly.readiness).toBe("CLARIFICATION_REQUIRED")
    expect(readOnly.reasons.some((reason) => reason.kind === "conflict")).toBe(true)

    const auth = Store.assess(
      version({
        objective: "Expose the API",
        constraints: [
          { kind: "requires_auth", statement: "Every request is authenticated" },
          { kind: "public_access", statement: "Publicly accessible" },
        ],
      }),
    )
    expect(auth.readiness).toBe("CLARIFICATION_REQUIRED")
  })

  it("blocks an unconfirmed high-risk assumption but allows derived safe assumptions", () => {
    const risky = Store.assess(
      version({
        objective: "Migrate the database",
        assumptions: [
          { id: "A-1", description: "Production writes are allowed", source: "unverified", affected: ["FR-1"], risk: "high", validated: false },
        ],
      }),
    )
    expect(risky.readiness).toBe("BLOCKED")

    const derived = Store.assess(
      version({
        objective: "Add a REST endpoint",
        assumptions: [
          { id: "A-2", description: "Existing auth is reused", source: "project", affected: ["FR-1"], risk: "low", validated: false },
        ],
      }),
    )
    expect(derived.readiness).toBe("READY_WITH_ASSUMPTIONS")

    const confirmed = Store.assess(
      version({
        objective: "Migrate the database",
        assumptions: [
          { id: "A-1", description: "Production writes are allowed", source: "unverified", affected: ["FR-1"], risk: "high", validated: true },
        ],
      }),
    )
    expect(confirmed.readiness).toBe("READY_WITH_ASSUMPTIONS")
  })

  it("requires acceptance criteria for explicit requirements only", () => {
    const missing = Store.assess(version({ functional: [requirement("FR-1", "Create a customer")] }))
    expect(missing.readiness).toBe("CLARIFICATION_REQUIRED")
    expect(missing.reasons.some((reason) => reason.kind === "criteria")).toBe(true)

    const proposed = Store.assess(version({ functional: [requirement("FR-2", "Add tracing", "proposed")] }))
    expect(proposed.readiness).toBe("READY")
  })

  it("records an answer as a decision, bumps the version and does not rewrite the request", () => {
    const { document, spec } = build({ openQuestions: [question("q1")] })

    const outcome = Store.answer(document, {
      id: spec.id,
      answers: [{ questionID: "q1", values: ["Stripe"], skipped: false, answeredAt: Date.now() }],
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return

    const latest = Store.current(outcome.value.spec)
    expect(outcome.value.spec.originalRequest).toBe("Create a payment API")
    expect(outcome.value.spec.versions).toHaveLength(1)
    expect(latest.version).toBe(2)
    expect(latest.decisions[0]).toMatchObject({ questionID: "q1", answer: "Stripe" })
  })

  it("rejects an unknown question and a blank answer", () => {
    const { document, spec } = build({ openQuestions: [question("q1")] })

    expect(
      Store.answer(document, {
        id: spec.id,
        answers: [{ questionID: "nope", values: ["x"], skipped: false, answeredAt: 1 }],
      }).ok,
    ).toBe(false)

    expect(
      Store.answer(document, {
        id: spec.id,
        answers: [{ questionID: "q1", values: ["  "], skipped: false, answeredAt: 1 }],
      }).ok,
    ).toBe(false)
  })

  it("never asks a question that is already answered or duplicated", () => {
    const { document, spec } = build({ openQuestions: [question("q1")] })
    const answered = Store.answer(document, {
      id: spec.id,
      answers: [{ questionID: "q1", values: ["Stripe"], skipped: false, answeredAt: 1 }],
    })
    expect(answered.ok).toBe(true)
    if (!answered.ok) return

    const latest = Store.current(answered.value.spec)
    const next = Store.askable(latest, [question("q1"), question("q2"), question("q2")])
    expect(next.map((item) => item.id)).toEqual(["q2"])
  })

  it("refuses handoff until the requirement is executable", () => {
    const { document, spec } = build({ openQuestions: [question("q1")] })
    const blocked = Store.handoff(document, spec.id)

    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.field).toBe("readiness")
  })

  it("maps accepted requirements to criteria on handoff without any permission grant", () => {
    const { document, spec } = build({
      functional: [requirement("FR-1", "Create a customer")],
      criteria: [criterion("AC-1", "FR-1")],
    })
    const outcome = Store.handoff(document, spec.id)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.value).toEqual({
      specID: spec.id,
      version: 1,
      readiness: "READY",
      tasks: [{ requirementID: "FR-1", criterionIDs: ["AC-1"] }],
    })
    const serialized = JSON.stringify(outcome.value)
    expect(serialized).not.toContain("permission")
    expect(serialized).not.toContain("approval")
  })

  it("appends a revision, marks affected criteria stale and reports a scope change", () => {
    const { document, spec } = build({
      functional: [requirement("FR-1", "Create a customer")],
      criteria: [criterion("AC-1", "FR-1")],
    })
    const latest = Store.current(spec)

    const outcome = Store.revise(document, {
      id: spec.id,
      version: {
        ...latest,
        functional: [requirement("FR-1", "Create or update a customer")],
      },
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return

    expect(outcome.value.scopeChanged).toBe(true)
    expect(outcome.value.spec.versions).toHaveLength(2)
    expect(outcome.value.spec.originalRequest).toBe("Create a payment API")
    expect(Store.current(outcome.value.spec).criteria[0].stale).toBe(true)
    expect(Store.assess(Store.current(outcome.value.spec)).readiness).toBe("CLARIFICATION_REQUIRED")
  })

  it("reports no scope change when nothing material changed", () => {
    const { document, spec } = build({
      functional: [requirement("FR-1", "Create a customer")],
      criteria: [criterion("AC-1", "FR-1")],
    })
    const outcome = Store.revise(document, { id: spec.id, version: { ...Store.current(spec) } })

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.value.scopeChanged).toBe(false)
    expect(outcome.value.stale).toEqual([])
  })

  it("keeps project specifications out of other projects", () => {
    const { document } = build({ projectID: projectA })

    expect(Store.visible(document, projectA)).toHaveLength(1)
    expect(Store.visible(document, projectB)).toHaveLength(0)
    // An unscoped read is not a project context, so it cannot see a project's requirements.
    expect(Store.visible(document)).toHaveLength(0)
  })

  it("round-trips through JSON and recovers from a corrupt document", () => {
    const { document } = build({ functional: [requirement("FR-1", "Create a customer")] })
    const reopened = Store.fromJson(JSON.stringify(document))

    expect(reopened.specs[0].originalRequest).toBe("Create a payment API")
    expect(reopened.specs[0].versions[0].functional[0].id).toBe("FR-1")
    expect(Store.fromJson("{ broken").specs).toEqual([])
    expect(Store.fromJson("").specs).toEqual([])
  })

  it("exports a markdown specification without inventing decisions", () => {
    const { spec } = build({
      objective: "Create a customer API",
      functional: [requirement("FR-1", "Create a customer")],
      criteria: [criterion("AC-1", "FR-1")],
    })
    const markdown = Store.toMarkdown(spec)

    expect(markdown).toContain("Create a customer API")
    expect(markdown).toContain("Given a valid request, when the endpoint is called, then the result is returned")
    expect(markdown).toContain("Readiness: READY")
    expect(markdown).toContain("## Decisions")
  })
})
