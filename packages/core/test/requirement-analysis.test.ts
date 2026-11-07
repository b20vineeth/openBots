import { describe, expect, it } from "bun:test"
import { Effect, Result } from "effect"
import { RequirementAnalysis } from "../src/requirement-analysis.js"

const response = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    objective: "Create a payment API",
    classification: "clear",
    functional: [{ id: "x", statement: "Create a payment API", origin: "explicit" }],
    criteria: [
      { id: "c", requirementID: "x", given: "a valid request", when: "the endpoint is called", then: "a result is returned" },
    ],
    questions: [],
    ...overrides,
  })

const question = (id: string, text: string, essential = true) => ({
  id,
  text,
  reason: "A decision is needed",
  choices: [],
  essential,
  affects: [],
})

describe("RequirementAnalysis", () => {
  it("treats conversation as informational and never calls the provider", () => {
    let calls = 0
    const result = Effect.runSync(
      RequirementAnalysis.analyze({
        request: "Hello, what does this repository do?",
        call: () => {
          calls += 1
          return Effect.succeed(response())
        },
      }),
    )

    expect(Result.isSuccess(result)).toBe(true)
    if (!Result.isSuccess(result)) return
    expect(result.success.source).toBe("informational")
    expect(result.success.attempts).toBe(0)
    expect(calls).toBe(0)
  })

  it("parses a provider specification and keeps identifiers stable across retries", () => {
    const first = RequirementAnalysis.parse(response({ criteria: [
      {
        id: "c",
        requirementID: "Create a payment API",
        given: "a valid request",
        when: "the endpoint is called",
        then: "a result is returned",
      },
    ] }))
    const second = RequirementAnalysis.parse(response())

    expect(Result.isSuccess(first)).toBe(true)
    expect(Result.isSuccess(second)).toBe(true)
    if (!Result.isSuccess(first) || !Result.isSuccess(second)) return
    expect(first.success.functional?.[0]?.id).toBe(second.success.functional?.[0]?.id)
    // A criterion that named its requirement by statement attaches to the normalised identifier.
    expect(first.success.criteria?.[0]?.requirementID).toBe(first.success.functional?.[0]?.id)
    // The identifier the model invented is resolved as well, so its criteria are never discarded and
    // the gate cannot be left unsatisfiable by a normalised identifier.
    const invented = RequirementAnalysis.parse(
      response({ criteria: [{ id: "c", requirementID: "x", given: "g", when: "w", then: "t" }] }),
    )
    if (!Result.isSuccess(invented)) return
    expect(invented.success.criteria).toHaveLength(1)
    expect(invented.success.criteria?.[0]?.requirementID).toBe(invented.success.functional?.[0]?.id)
  })

  it("rejects a malformed response, bounds the retries and discloses the fallback", () => {
    let calls = 0
    const result = Effect.runSync(
      RequirementAnalysis.analyze({
        request: "Create a payment API",
        attempts: 2,
        call: () => {
          calls += 1
          return Effect.succeed("<html>not a specification</html>")
        },
      }),
    )

    expect(calls).toBe(2)
    expect(Result.isSuccess(result)).toBe(true)
    if (!Result.isSuccess(result)) return
    expect(result.success.source).toBe("fallback")
    expect(result.success.discarded).toHaveLength(2)
    // The fallback is never silent: it records why the requirements were derived from the text.
    expect(result.success.output.assumptions?.[0]?.source).toBe("unverified")
    expect(result.success.output.assumptions?.[0]?.risk).toBe("low")
  })

  it("retries once after an unreadable response and uses the second attempt", () => {
    const replies = ["", response()]
    let calls = 0
    const result = Effect.runSync(
      RequirementAnalysis.analyze({
        request: "Create a payment API",
        call: () => Effect.succeed(replies[calls++] ?? ""),
      }),
    )

    expect(calls).toBe(2)
    if (!Result.isSuccess(result)) return
    expect(result.success.source).toBe("provider")
    expect(result.success.attempts).toBe(2)
  })

  it("deduplicates repeated questions and keeps one stable identifier", () => {
    const parsed = RequirementAnalysis.parse(
      response({
        questions: [
          question("a", "Which payment provider should the API use?"),
          question("b", "Which payment provider should the API use?"),
        ],
      }),
    )

    expect(Result.isSuccess(parsed)).toBe(true)
    if (!Result.isSuccess(parsed)) return
    expect(parsed.success.questions ?? []).toHaveLength(1)
    const repeated = RequirementAnalysis.parse(
      response({ questions: [question("z", "Which payment provider should the API use?")] }),
    )
    expect(parsed.success.questions?.[0]?.id).toBe(
      Result.isSuccess(repeated) ? repeated.success.questions?.[0]?.id : undefined,
    )
  })

  it("refuses questions that would collect a credential", () => {
    const parsed = RequirementAnalysis.parse(
      response({
        questions: [
          question("a", "Please paste the Stripe API key for this environment."),
          question("b", "Which payment provider should the API use?"),
        ],
      }),
    )

    expect(Result.isSuccess(parsed)).toBe(true)
    if (!Result.isSuccess(parsed)) return
    expect((parsed.success.questions ?? []).map((item) => item.text)).toEqual([
      "Which payment provider should the API use?",
    ])
  })

  it("asks at most three essential questions and downgrades the rest", () => {
    const parsed = RequirementAnalysis.parse(
      response({
        questions: [
          question("a", "Which provider?"),
          question("b", "Which currency?"),
          question("c", "Which region?"),
          question("d", "Which webhook signing algorithm?"),
        ],
      }),
    )

    expect(Result.isSuccess(parsed)).toBe(true)
    if (!Result.isSuccess(parsed)) return
    expect((parsed.success.questions ?? []).filter((item) => item.essential)).toHaveLength(3)
  })

  it("reports structural contradictions instead of resolving them", () => {
    const parsed = RequirementAnalysis.parse(
      response({
        constraints: [
          { kind: "read_only", statement: "Analysis only" },
          { kind: "modifies_files", statement: "Fix the defect" },
        ],
      }),
    )

    expect(Result.isSuccess(parsed)).toBe(true)
    if (!Result.isSuccess(parsed)) return
    expect(parsed.success.classification).toBe("conflicting")
    expect(RequirementAnalysis.conflicts(parsed.success.constraints ?? [])).toEqual([
      "The request requires both 'read_only' and 'modifies_files'.",
    ])
  })

  it("cannot smuggle a permission or an approval through model output", () => {
    const parsed = RequirementAnalysis.parse(
      response({ permissions: [{ action: "*", resource: "*", effect: "allow" }], approval: "granted" }),
    )

    expect(Result.isSuccess(parsed)).toBe(true)
    if (!Result.isSuccess(parsed)) return
    const serialized = JSON.stringify(parsed.success)
    expect(serialized).not.toContain("permission")
    expect(serialized).not.toContain("approval")
  })

  it("preserves read-only scope when analysis is unavailable", () => {
    const result = Effect.runSync(
      RequirementAnalysis.analyze({
        request: "Analyze the authentication flow and report the findings",
        attempts: 1,
        call: () => Effect.succeed(""),
      }),
    )

    if (!Result.isSuccess(result)) return
    expect(result.success.output.constraints).toEqual([
      { kind: "read_only", statement: "The request asks for analysis, not a change." },
    ])
  })

  it("fails an empty request rather than inventing one", () => {
    const result = Effect.runSync(
      RequirementAnalysis.analyze({ request: "   ", call: () => Effect.succeed(response()) }),
    )

    expect(Result.isFailure(result)).toBe(true)
  })
})
