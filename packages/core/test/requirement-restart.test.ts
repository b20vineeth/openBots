import { describe, expect, it } from "bun:test"
import { SessionID } from "@openbots/schema/session-id"
import { Effect, Result } from "effect"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Requirement } from "../src/requirement.js"
import { RequirementAnalysis } from "../src/requirement-analysis.js"
import { RequirementGate } from "../src/requirement-gate.js"
import { RequirementState } from "../src/requirement-state.js"

/**
 * The durable half of the gate: a pending clarification has to survive a process restart, and the
 * answer recorded afterwards must apply to the version that was persisted.
 *
 * The store is the real file store the plugin uses, reopened from disk, so this exercises the same
 * atomic write a running application performs.
 */

const output = () => {
  const parsed = RequirementAnalysis.parse(
    JSON.stringify({
      objective: "Create a payment API",
      classification: "missing_information",
      functional: [{ id: "FR-1", statement: "Create a payment API", origin: "explicit" }],
      criteria: [
        {
          id: "AC-1",
          requirementID: "FR-1",
          given: "a valid request",
          when: "the endpoint is called",
          then: "a payment is created",
        },
      ],
      questions: [
        {
          id: "q1",
          text: "Which payment provider should the API use?",
          reason: "The provider decides the integration",
          choices: [
            { value: "existing", label: "Existing project provider" },
            { value: "stripe", label: "Stripe" },
          ],
          essential: true,
          affects: ["FR-1"],
        },
      ],
    }),
  )
  if (!Result.isSuccess(parsed)) throw new Error("the analysis fixture no longer parses")
  return parsed.success
}

describe("Requirement persistence across a restart", () => {
  it("restores a pending clarification and accepts its answer after reopening the store", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "openbots-requirement-"))
    try {
      const sessionID = SessionID.create()
      const written = await Requirement.open(directory)
      const state = RequirementState.create({ document: written.read, write: written.write })
      const started = RequirementGate.start(state.document(), {
        request: "Create a payment API",
        sessionID,
        output: output(),
      })
      expect(started.ok).toBe(true)
      if (!started.ok) return
      await Effect.runPromise(state.save(started.value.document))

      // A new process: everything below reads only what is on disk.
      const reopened = await Requirement.open(directory)
      expect(reopened.read.specs).toHaveLength(1)
      const restored = reopened.read.specs[0]!
      expect(restored.sessionID).toBe(sessionID)
      expect(Requirement.current(restored).state).toBe("awaiting_user")
      expect(RequirementGate.gate(restored).allowed).toBe(false)

      // The analysis normalises question identifiers, so the answer names the stored one.
      const questionID = Requirement.current(restored).openQuestions[0]!.id
      const answered = RequirementGate.respond(reopened.read, {
        specID: restored.id,
        sessionID,
        expectedVersion: 1,
        answers: [{ questionID, values: ["stripe"], skipped: false, answeredAt: Date.now() }],
      })
      expect(answered.ok).toBe(true)
      if (!answered.ok) return
      expect(answered.value.view.executable).toBe(true)
      expect(answered.value.view.decisions[0]).toMatchObject({ questionID, answer: "stripe" })

      await Effect.runPromise(RequirementState.create({ write: reopened.write }).save(answered.value.document))

      const final = await Requirement.open(directory)
      const stored = final.read.specs[0]!
      // The original request is untouched; the decision created the next version.
      expect(stored.originalRequest).toBe("Create a payment API")
      expect(Requirement.current(stored).version).toBe(2)
      expect(RequirementGate.gate(stored).allowed).toBe(true)
      // The answer is a decision, never a permission the stored document could carry.
      expect(JSON.stringify(stored)).not.toContain("permission")
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
